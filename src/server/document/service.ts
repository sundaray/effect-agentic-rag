import { Context, Data, Effect, Layer } from "effect";

import { QueueService } from "../adapters/queue-service";
import { StorageService } from "../adapters/storage-service";
import { INGEST_PIPELINE_VERSION } from "../ingestion/config";
import {
  DocumentDbError,
  DocumentNotFoundError,
  IdempotencyConflictError,
  IngestRetryableError,
} from "./errors";
import { DocumentRepo } from "./repo";
import type {
  DocumentStatus,
  IdempotencyKey,
  IngestPayload,
} from "./schemas";

// The R2 key is derived from the durable document ID.
export function pageTextKey(docId: string) {
  return `pages/${docId}.json`;
}

class RequestHashError extends Data.TaggedError("RequestHashError")<{
  readonly cause: string;
}> {}

function requestHashFor(payload: IngestPayload) {
  return Effect.tryPromise({
    try: async () => {
      const normalizedRequest = JSON.stringify({
        fileName: payload.fileName,
        pages: payload.pages.map((page) => ({
          page: page.page,
          text: page.text,
        })),
      });
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(normalizedRequest),
      );

      return Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
    },
    catch: (error) => new RequestHashError({ cause: String(error) }),
  }).pipe(
    Effect.tapError((error) =>
      Effect.logError("Upload request hashing failed", error).pipe(
        Effect.annotateLogs({ method: "DocumentService.ingestDocument" }),
      ),
    ),
  );
}

/* ============================================================
 * 1. DEFINITION
 * ============================================================ */

export class DocumentService extends Context.Service<
  DocumentService,
  {
    ingestDocument: (
      idempotencyKey: IdempotencyKey,
      payload: IngestPayload,
    ) => Effect.Effect<
      { readonly docId: string },
      IdempotencyConflictError | IngestRetryableError
    >;

    getDocumentStatus: (
      docId: string,
    ) => Effect.Effect<DocumentStatus, DocumentNotFoundError | DocumentDbError>;
  }
>()("rag/DocumentService") {}

/* ============================================================
 * 2. IMPLEMENTATION
 * ============================================================ */

export const documentServiceLive = Layer.effect(
  DocumentService,
  Effect.gen(function* () {
    const documents = yield* DocumentRepo;
    const storage = yield* StorageService;
    const queue = yield* QueueService;

    // Reserve in D1 first. A retry with the same key resumes any missing step.
    function ingestDocument(
      idempotencyKey: IdempotencyKey,
      payload: IngestPayload,
    ) {
      return Effect.gen(function* () {
        const requestHash = yield* requestHashFor(payload);
        const candidateDocId = crypto.randomUUID();
        const reservation = yield* documents.reservePendingUpload({
          candidateDocId,
          idempotencyKey,
          requestHash,
          r2Key: pageTextKey(candidateDocId),
          fileName: payload.fileName,
          pipelineVersion: INGEST_PIPELINE_VERSION,
        });

        if (reservation.requestHash !== requestHash) {
          return yield* Effect.fail(new IdempotencyConflictError({}));
        }

        const needsDispatch =
          reservation.status === "pending" ||
          (reservation.status === "processing" &&
            (reservation.leaseExpiresAt === null ||
              reservation.leaseExpiresAt <= Date.now()));

        if (!needsDispatch) {
          return { docId: reservation.docId };
        }

        yield* storage.putJsonIfAbsent(
          reservation.r2Key,
          payload.pages,
          requestHash,
        );
        yield* queue.enqueueIngestJob({
          docId: reservation.docId,
        });

        return { docId: reservation.docId };
      }).pipe(
        Effect.catchTag("StorageObjectConflictError", () =>
          Effect.fail(new IdempotencyConflictError({})),
        ),
        Effect.catchTags({
          RequestHashError: () => Effect.fail(new IngestRetryableError({})),
          DocumentRepoError: () => Effect.fail(new IngestRetryableError({})),
          StoragePutError: () => Effect.fail(new IngestRetryableError({})),
          QueueSendError: () => Effect.fail(new IngestRetryableError({})),
        }),
      );
    }

    // Read the state that the browser polls while the job runs.
    function getDocumentStatus(docId: string) {
      return documents.findStatus(docId).pipe(
        Effect.mapError(() => new DocumentDbError({})),
        Effect.flatMap((status) =>
          status === null
            ? Effect.fail(new DocumentNotFoundError({ docId }))
            : Effect.succeed(status),
        ),
      );
    }

    return DocumentService.of({ ingestDocument, getDocumentStatus });
  }),
);
