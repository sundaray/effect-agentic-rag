import { useNavigate } from "@tanstack/react-router";
import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Cause, Exit, Option } from "effect";
import { Atom, AsyncResult } from "effect/unstable/reactivity";
import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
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

/** Local extraction state. None of this belongs to the form values. */
type Extraction =
  | { readonly kind: "none" }
  | { readonly kind: "running"; readonly pagesDone: number; readonly pagesTotal: number }
  | { readonly kind: "done"; readonly pages: ReadonlyArray<PdfPage> };

/**
 * One component for the whole run: pick a file, read it, send it, watch it
 * index, open the chat.
 *
 * It used to be three, split at the moment a docId arrived, because polling
 * needs an id and hooks cannot be called conditionally. That split unmounted
 * the form element and every piece of state behind it halfway through the run,
 * which is what left the Embed button on a failed job attached to no form and
 * holding no pages to send. `documentStatusAtom` taking a null id removes the
 * reason for the split, so the form now outlives the whole run.
 */
export function EmbedForm({
  onActiveDocument,
}: {
  /**
   * Called with the document this card is now reporting on, so the page can
   * leave it out of any list it shows elsewhere, and with `undefined` when the
   * card goes back to having nothing to report.
   */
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

  // Held across retries on purpose. Resending the same body with the same key
  // is what makes a retry safe; a fresh key would create a second document.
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
      // The schema owns type, size, and emptiness. Only run pdf.js once those
      // pass, so a 60 MB file is never read into memory to be rejected after.
      const parsed = uploadFormStandardSchema["~standard"].validate({
        file: selected,
      });
      const outcome = parsed instanceof Promise ? await parsed : parsed;
      if (outcome.issues) return;

      setFile({
        fileName: selected.name,
        sizeLabel: formatBytes(selected.size),
      });

      const controller = new AbortController();
      abortController.current = controller;
      setExtraction({ kind: "running", pagesDone: 0, pagesTotal: 0 });

      const result = await extractPdfPages(selected, {
        signal: controller.signal,
        onProgress: (pagesDone, pagesTotal) =>
          setExtraction({ kind: "running", pagesDone, pagesTotal }),
      }).catch(() => null);

      if (controller.signal.aborted) return;

      // A PDF that cannot be read will never embed, so keeping its card would
      // leave a dead file on screen for the reader to work out what to do with.
      // The card goes and the reason takes its place above the drop zone.
      if (result === null || !result.ok) {
        reset();
        setFailureMessage(
          result === null
            ? PARSE_MESSAGES.workerFailed
            : PARSE_MESSAGES[result.failure],
        );
        return;
      }

      setExtraction({ kind: "done", pages: result.pages });
    },
    [reset, setError, setValue],
  );

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    if (extraction.kind !== "done" || !values.file) return;

    idempotencyKey.current ??= crypto.randomUUID();

    const exit = await ingestDocument({
      payload: { fileName: values.file.name, pages: extraction.pages },
      headers: { "idempotency-key": idempotencyKey.current },
    });

    Exit.match(exit, {
      onSuccess: (accepted) => {
        setDocId(accepted.docId);
        onActiveDocument?.(accepted.docId);

        // Saved the moment the server accepts it, not once it is ready.
        // Reloading while it indexes would otherwise lose it for good: the card
        // forgets the job, and a document nothing holds the id for can never be
        // reached again.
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

  const job = docId === null ? null : jobViewFor(statusResult);
  const jobFailure = job?.kind === "over" ? job.message : null;

  // A run that ends badly clears itself, so the reader is left in front of a
  // working drop zone rather than a card whose only button does nothing.
  //
  // A layout effect rather than an effect because the state below already
  // renders the message this pass. Both renders paint the same thing, so the
  // dead card never reaches the screen.
  useLayoutEffect(() => {
    if (jobFailure === null) return;
    reset();
    setFailureMessage(jobFailure);
  }, [jobFailure, reset]);

  const state = cardStateFor({
    // Whichever is live. All three describe a file that is no longer here.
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

/* ----------------------------------------------------------------- the job */

/**
 * What the poll says, split by whether the run can still get anywhere.
 *
 * `over` is not the same as an error arriving. A database that could not answer
 * one poll says nothing about the job, so that stays `live` and shows the
 * trouble as an alert beside a card that is still running.
 */
type JobView =
  | { readonly kind: "over"; readonly message: string }
  | {
      readonly kind: "live";
      readonly status: "pending" | "processing" | "ready";
      readonly detail: string;
      readonly alert?: string;
    };

/** Read off the atom, so the endpoint's error union is never restated here. */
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
    // The server is reachable and has never heard of this id. Waiting cannot
    // fix that, so the run is over.
    .onErrorTag(
      "DocumentNotFoundError",
      (): JobView => ({
        kind: "over",
        message: "We lost track of this document. Please try again.",
      }),
    )
    // One poll that could not be answered says nothing about the job, so the
    // card carries on saying what is almost certainly still true and the banner
    // carries the doubt. "Last known status" used to sit here, which named a
    // status instead of giving one.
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

/* --------------------------------------------------------------- the state */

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
  // First, because the file this is about has already been let go of.
  if (message) return { kind: "error", message };
  if (!file) return { kind: "idle" };

  // Then the job, because once the server has the pages nothing local matters.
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

  return { kind: "idle" };
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
