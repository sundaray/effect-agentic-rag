import { useNavigate } from "@tanstack/react-router";
import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Cause, Exit, Option } from "effect";
import { Atom, AsyncResult } from "effect/unstable/reactivity";
import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useForm } from "react-hook-form";

import { documentStatusAtom, ingestDocumentAtom } from "@/atoms/document";
import {
  savedDocumentsAtom,
  withSavedDocument,
} from "@/atoms/saved-documents";
import {
  EmbedCard,
  type EmbedCardState,
  type FileSummary,
} from "@/components/embed/embed-card";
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

const PARSE_MESSAGES: Record<ExtractionFailure, string> = {
  passwordProtected:
    "This PDF is password protected. Remove the password and try again.",
  invalidPdf: "This is not a valid PDF file. Try another copy.",
  noSelectableText: "No text could be read from this PDF. Try a different one.",
  workerFailed: "The PDF reader failed to start. Reload the page and try again.",
};

type Extraction =
  | { readonly kind: "none" }
  | { readonly kind: "running"; readonly pagesDone: number; readonly pagesTotal: number }
  | { readonly kind: "done"; readonly pages: ReadonlyArray<PdfPage> };

export function EmbedForm({
  onActiveDocument,
}: {
  readonly onActiveDocument?: (docId: string | undefined) => void;
}) {
  const navigate = useNavigate();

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

  const [file, setFile] = useState<FileSummary | null>(null);
  const [extraction, setExtraction] = useState<Extraction>({ kind: "none" });
  const [docId, setDocId] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [failureMessage, setFailureMessage] = useState<string | null>(null);

  const idempotencyKey = useRef<string | null>(null);
  const abortController = useRef<AbortController | null>(null);

  const setSaved = useAtomSet(savedDocumentsAtom);
  const ingestDocument = useAtomSet(ingestDocumentAtom, {
    mode: "promiseExit",
  });
  const statusResult = useAtomValue(documentStatusAtom(docId));

  const reset = useCallback(() => {
    abortController.current?.abort();
    abortController.current = null;
    idempotencyKey.current = null;
    setExtraction({ kind: "none" });
    setFile(null);
    setDocId(null);
    setServerError(null);
    setFailureMessage(null);
    setValue("file", null);
    clearErrors();
    onActiveDocument?.(undefined);
  }, [clearErrors, onActiveDocument, setValue]);

  const onSelectFiles = useCallback(
    async (files: ReadonlyArray<File>) => {
      reset();

      if (files.length > 1) {
        setError("file", { message: MULTIPLE_FILES_MESSAGE });
        return;
      }
      const selected = files[0];
      if (!selected) return;

      setValue("file", selected, { shouldValidate: true });
      const parsed = uploadFormStandardSchema["~standard"].validate({
        file: selected,
      });
      const outcome = parsed instanceof Promise ? await parsed : parsed;
      if (outcome.issues) return;

      setFile({
        fileName: selected.name,
        sizeLabel: formatBytes(selected.size),
      });
    },
    [reset, setError, setValue],
  );

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    if (!values.file) return;

    let pages: ReadonlyArray<PdfPage>;

    if (extraction.kind === "done") {
      pages = extraction.pages;
    } else {
      const controller = new AbortController();
      abortController.current = controller;
      setExtraction({ kind: "running", pagesDone: 0, pagesTotal: 0 });

      const result = await extractPdfPages(values.file, {
        signal: controller.signal,
        onProgress: (pagesDone, pagesTotal) =>
          setExtraction({ kind: "running", pagesDone, pagesTotal }),
      }).catch(() => null);

      if (controller.signal.aborted) return;
      abortController.current = null;

      if (result === null || !result.ok) {
        reset();
        setFailureMessage(
          result === null
            ? PARSE_MESSAGES.workerFailed
            : PARSE_MESSAGES[result.failure],
        );
        return;
      }

      pages = result.pages;
      setExtraction({ kind: "done", pages });
    }

    idempotencyKey.current ??= crypto.randomUUID();

    const exit = await ingestDocument({
      payload: { fileName: values.file.name, pages },
      headers: { "idempotency-key": idempotencyKey.current },
    });

    Exit.match(exit, {
      onSuccess: (accepted) => {
        setDocId(accepted.docId);
        onActiveDocument?.(accepted.docId);

        if (file) {
          setSaved((saved) =>
            withSavedDocument(saved, {
              docId: accepted.docId,
              fileName: file.fileName,
            }),
          );
        }
      },
      onFailure: (cause) => {
        const failure = Cause.findErrorOption(cause);
        setServerError(
          Option.isSome(failure) ? failure.value.message : NETWORK_MESSAGE,
        );
      },
    });
  });

  const job = docId === null ? null : jobViewFor(statusResult);
  const jobFailure = job?.kind === "over" ? job.message : null;
  const readyToChat = job?.kind === "live" && job.status === "ready";

  useLayoutEffect(() => {
    if (jobFailure === null) return;
    reset();
    setFailureMessage(jobFailure);
  }, [jobFailure, reset]);

  useEffect(() => {
    if (docId === null || !readyToChat) return;

    void navigate({ to: "/chat/$docId", params: { docId } });
  }, [docId, navigate, readyToChat]);

  const state = cardStateFor({
    message: errors.file?.message ?? jobFailure ?? failureMessage,
    file,
    extraction,
    isSubmitting,
    serverError,
    job,
  });

  return (
    <EmbedCard
      state={state}
      handlers={{
        onSubmit,
        onSelectFiles,
        onRemove: reset,
        onCancel: reset,
        onOpenChat:
          docId === null
            ? undefined
            : () => navigate({ to: "/chat/$docId", params: { docId } }),
      }}
    />
  );
}

type JobView =
  | { readonly kind: "over"; readonly message: string }
  | {
      readonly kind: "live";
      readonly status: "pending" | "processing" | "ready";
      readonly detail: string;
      readonly alert?: string;
    };

type StatusResult =
  ReturnType<typeof documentStatusAtom> extends Atom.Atom<infer Value>
    ? Value
    : never;

function jobViewFor(result: StatusResult): JobView {
  return AsyncResult.builder(result)
    .onInitial(
      (): JobView => ({
        kind: "live",
        status: "pending",
        detail: "Preparing text",
      }),
    )
    .onErrorTag(
      "DocumentNotFoundError",
      (): JobView => ({
        kind: "over",
        message: "We lost track of this document. Please try again.",
      }),
    )
    .onErrorTag(
      "DocumentDbError",
      (error): JobView => ({
        kind: "live",
        status: "processing",
        detail: "Embedding text",
        alert: error.message,
      }),
    )
    .onFailure(
      (): JobView => ({
        kind: "live",
        status: "processing",
        detail: "Embedding text",
        alert: NETWORK_MESSAGE,
      }),
    )
    .onSuccess((status): JobView => {
      if (status.status === "ready") {
        return { kind: "live", status: "ready", detail: "Embeddings indexed" };
      }
      if (status.status === "failed") {
        return { kind: "over", message: "Embedding failed. Please try again." };
      }
      return {
        kind: "live",
        status: status.status,
        detail:
          status.status === "processing" ? "Embedding text" : "Preparing text",
      };
    })
    .exhaustive();
}

function cardStateFor({
  message,
  file,
  extraction,
  isSubmitting,
  serverError,
  job,
}: {
  message: string | undefined | null;
  file: FileSummary | null;
  extraction: Extraction;
  isSubmitting: boolean;
  serverError: string | null;
  job: JobView | null;
}): EmbedCardState {
  if (message) return { kind: "error", message };
  if (!file) return { kind: "idle" };

  if (job !== null && job.kind === "live") {
    return {
      kind: "job",
      file,
      status: job.status,
      detail: job.detail,
      alert: job.alert,
    };
  }

  if (extraction.kind === "running") {
    return {
      kind: "parsing",
      file,
      pagesDone: extraction.pagesDone,
      pagesTotal: Math.max(extraction.pagesTotal, 1),
    };
  }

  if (extraction.kind === "done") {
    if (isSubmitting) return { kind: "uploading", file };
    if (serverError) {
      return {
        kind: "serverError",
        file,
        pageCount: extraction.pages.length,
        message: serverError,
      };
    }
    return { kind: "parsed", file, pageCount: extraction.pages.length };
  }

  return { kind: "selected", file };
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
