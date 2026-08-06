import { useNavigate } from "@tanstack/react-router";
import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Cause, Exit, Option } from "effect";
import { AsyncResult } from "effect/unstable/reactivity";
import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { useCallback, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";

import { documentStatusAtom, ingestDocumentAtom } from "@/atoms/document";
import {
  savedDocumentsAtom,
  withSavedDocument,
} from "@/atoms/saved-documents";
import {
  UploadPanel,
  type FileSummary,
  type UploadPanelState,
} from "@/components/upload/upload-panel";
import {
  extractPdfPages,
  type ExtractionFailure,
} from "@/lib/pdf/extract-pdf-pages";
import {
  MULTIPLE_FILES_MESSAGE,
  uploadFormStandardSchema,
  type UploadFormValues,
} from "@/schema/upload-schema";
import type { PdfPage } from "@/server/document/schemas";

const NETWORK_MESSAGE =
  "Could not reach the server. Check your connection and try again.";

const PARSE_MESSAGES: Record<
  ExtractionFailure,
  { readonly message: string; readonly icon: "lock" | "corrupt" | "scan" | "alert" }
> = {
  passwordProtected: {
    icon: "lock",
    message: "This PDF is password protected. Remove the password and try again.",
  },
  invalidPdf: {
    icon: "corrupt",
    message: "This is not a valid PDF file. Try another copy.",
  },
  noSelectableText: {
    icon: "scan",
    message: "No text could be read from this PDF. Try a different one.",
  },
  workerFailed: {
    icon: "alert",
    message: "The PDF reader failed to start. Reload the page and try again.",
  },
};

/** Local extraction state. None of this belongs to the form. */
type Extraction =
  | { readonly kind: "none" }
  | { readonly kind: "running"; readonly pagesDone: number; readonly pagesTotal: number }
  | { readonly kind: "done"; readonly pages: ReadonlyArray<PdfPage> }
  | { readonly kind: "failed"; readonly failure: ExtractionFailure };

export function UploadForm({
  onActiveDocument,
}: {
  /**
   * Called with the document this panel is now reporting on, so the page can
   * leave it out of any list it shows elsewhere.
   */
  readonly onActiveDocument?: (docId: string) => void;
}) {
  const [docId, setDocId] = useState<string | null>(null);
  const [fileSummary, setFileSummary] = useState<FileSummary | null>(null);
  const setSaved = useAtomSet(savedDocumentsAtom);

  // Saved the moment the server accepts it, not once it is ready. Reloading
  // while it indexes would otherwise lose it for good: the drop zone forgets
  // the job, and a document nothing holds the id for can never be reached
  // again. Written here rather than in an effect because this is an event, and
  // writing it once on acceptance is what stops a later render from putting
  // back an entry the list has since pruned.
  const acceptDocument = (accepted: string) => {
    setDocId(accepted);
    onActiveDocument?.(accepted);

    if (fileSummary) {
      setSaved((saved) =>
        withSavedDocument(saved, {
          docId: accepted,
          fileName: fileSummary.fileName,
        }),
      );
    }
  };

  if (docId && fileSummary) {
    return <JobPanel docId={docId} file={fileSummary} />;
  }

  return (
    <IngestForm
      onAccepted={acceptDocument}
      fileSummary={fileSummary}
      setFileSummary={setFileSummary}
    />
  );
}

/* ------------------------------------------------ everything before a docId */

function IngestForm({
  onAccepted,
  fileSummary,
  setFileSummary,
}: {
  onAccepted: (docId: string) => void;
  fileSummary: FileSummary | null;
  setFileSummary: (file: FileSummary | null) => void;
}) {
  const {
    handleSubmit,
    setValue,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<UploadFormValues>({
    resolver: standardSchemaResolver(uploadFormStandardSchema),
    defaultValues: { file: null },
  });

  const [extraction, setExtraction] = useState<Extraction>({ kind: "none" });
  const [serverError, setServerError] = useState<string | null>(null);

  // Held across retries on purpose. Resending the same body with the same key
  // is what makes a retry safe; a fresh key would create a second document.
  const idempotencyKey = useRef<string | null>(null);
  const abortController = useRef<AbortController | null>(null);

  const ingestDocument = useAtomSet(ingestDocumentAtom, {
    mode: "promiseExit",
  });

  const reset = useCallback(() => {
    abortController.current?.abort();
    abortController.current = null;
    idempotencyKey.current = null;
    setExtraction({ kind: "none" });
    setFileSummary(null);
    setServerError(null);
    setValue("file", null);
    clearErrors();
  }, [clearErrors, setFileSummary, setValue]);

  const onSelectFiles = useCallback(
    async (files: ReadonlyArray<File>) => {
      reset();

      if (files.length > 1) {
        setError("file", { message: MULTIPLE_FILES_MESSAGE });
        return;
      }
      const file = files[0];
      if (!file) return;

      setValue("file", file, { shouldValidate: true });
      // The schema owns type, size, and emptiness. Only run pdf.js once those
      // pass, so a 60 MB file is never read into memory to be rejected after.
      const parsed = uploadFormStandardSchema["~standard"].validate({ file });
      const outcome = parsed instanceof Promise ? await parsed : parsed;
      if (outcome.issues) return;

      setFileSummary({ fileName: file.name, sizeLabel: formatBytes(file.size) });

      const controller = new AbortController();
      abortController.current = controller;
      setExtraction({ kind: "running", pagesDone: 0, pagesTotal: 0 });

      const result = await extractPdfPages(file, {
        signal: controller.signal,
        onProgress: (pagesDone, pagesTotal) =>
          setExtraction({ kind: "running", pagesDone, pagesTotal }),
      }).catch(() => null);

      if (controller.signal.aborted) return;
      if (result === null) {
        setExtraction({ kind: "failed", failure: "workerFailed" });
        return;
      }

      setExtraction(
        result.ok
          ? { kind: "done", pages: result.pages }
          : { kind: "failed", failure: result.failure },
      );
    },
    [reset, setError, setFileSummary, setValue],
  );

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);

    // The attachment already explained why it failed, and the file is not
    // usable, so clear it and move the message to the field slot rather than
    // leaving a dead file card the user has to work out what to do with.
    if (extraction.kind === "failed") {
      reset();
      setError("file", {
        message: "That PDF could not be read. Choose another file.",
      });
      return;
    }
    if (extraction.kind !== "done" || !values.file) return;

    idempotencyKey.current ??= crypto.randomUUID();

    const exit = await ingestDocument({
      payload: { fileName: values.file.name, pages: extraction.pages },
      headers: { "idempotency-key": idempotencyKey.current },
    });

    Exit.match(exit, {
      onSuccess: (accepted) => onAccepted(accepted.docId),
      onFailure: (cause) => {
        // Typed wire errors carry their own copy. Transport failures never
        // reach the error channel at all, they arrive as defects, which is
        // exactly how we know nothing answered.
        const failure = Cause.findErrorOption(cause);
        setServerError(
          Option.isSome(failure) ? failure.value.message : NETWORK_MESSAGE,
        );
      },
    });
  });

  const state = panelStateFor({
    extraction,
    fileSummary,
    fieldError: errors.file?.message,
    isSubmitting,
    serverError,
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <UploadPanel
        state={state}
        handlers={{
          onSelectFiles,
          onRemove: reset,
          onCancel: reset,
        }}
      />
    </form>
  );
}

function panelStateFor({
  extraction,
  fileSummary,
  fieldError,
  isSubmitting,
  serverError,
}: {
  extraction: Extraction;
  fileSummary: FileSummary | null;
  fieldError: string | undefined;
  isSubmitting: boolean;
  serverError: string | null;
}): UploadPanelState {
  if (fieldError) return { kind: "fieldError", message: fieldError };
  if (!fileSummary) return { kind: "idle" };

  if (extraction.kind === "running") {
    return {
      kind: "parsing",
      file: fileSummary,
      pagesDone: extraction.pagesDone,
      pagesTotal: Math.max(extraction.pagesTotal, 1),
    };
  }

  if (extraction.kind === "failed") {
    const { message, icon } = PARSE_MESSAGES[extraction.failure];
    return { kind: "parseError", file: fileSummary, message, icon };
  }

  if (extraction.kind === "done") {
    if (isSubmitting) {
      return {
        kind: "uploading",
        file: fileSummary,
        pageCount: extraction.pages.length,
      };
    }
    if (serverError) {
      return {
        kind: "serverError",
        file: fileSummary,
        pageCount: extraction.pages.length,
        message: serverError,
      };
    }
    return {
      kind: "parsed",
      file: fileSummary,
      pageCount: extraction.pages.length,
    };
  }

  return { kind: "idle" };
}

/* ------------------------------------------------- everything after a docId */

function JobPanel({ docId, file }: { docId: string; file: FileSummary }) {
  const navigate = useNavigate();
  const result = useAtomValue(documentStatusAtom(docId));
  const setSaved = useAtomSet(savedDocumentsAtom);

  const openChat = () => navigate({ to: "/chat/$docId", params: { docId } });

  // Saved as soon as the server accepts it, not once it is ready. Reloading
  // while it indexes would otherwise lose it: the drop zone forgets the job,
  // and a document nothing has the id for can never be reached again. Saving
  // here also keeps the store off the server, since this panel only ever
  // renders after someone has pressed Embed.
  useEffect(() => {
    setSaved((saved) =>
      withSavedDocument(saved, { docId, fileName: file.fileName }),
    );
  }, [docId, file.fileName, setSaved]);

  const state = AsyncResult.builder(result)
    .onInitial(
      (): UploadPanelState => ({
        kind: "job",
        file,
        status: "pending",
        detail: "Waiting to start",
      }),
    )
    .onErrorTag(
      "DocumentNotFoundError",
      (error): UploadPanelState => ({
        kind: "job",
        file,
        status: "failed",
        detail: "Status unknown",
        alert: error.message,
      }),
    )
    .onErrorTag(
      "DocumentDbError",
      (error): UploadPanelState => ({
        kind: "job",
        file,
        status: "processing",
        detail: "Last known status",
        alert: error.message,
      }),
    )
    .onFailure(
      (): UploadPanelState => ({
        kind: "job",
        file,
        status: "failed",
        detail: "Status unknown",
        alert: NETWORK_MESSAGE,
      }),
    )
    .onSuccess((status): UploadPanelState => {
      if (status.status === "ready") {
        return {
          kind: "job",
          file,
          status: "ready",
          detail: `${status.chunkCount ?? 0} chunks indexed`,
        };
      }
      if (status.status === "failed") {
        return {
          kind: "job",
          file,
          status: "failed",
          detail: "Stopped after 3 attempts",
          alert: status.error ?? "Embedding failed. Please try again.",
        };
      }
      return {
        kind: "job",
        file,
        status: status.status,
        detail:
          status.status === "processing"
            ? "Embedding your document"
            : "Waiting to start",
      };
    })
    .exhaustive();

  return <UploadPanel state={state} handlers={{ onOpenChat: openChat }} />;
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
