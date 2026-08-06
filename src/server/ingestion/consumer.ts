import { Data, Effect, Schema } from "effect";

import { EmbeddingService } from "../adapters/embedding-service";
import { ChunkingService } from "../adapters/chunking-service";
import { ingestJobSchema } from "../adapters/queue-service";
import { StorageService } from "../adapters/storage-service";
import { VectorStoreService } from "../adapters/vector-store-service";
import { DocumentRepo } from "../document/repo";
import { pdfPageSchema } from "../document/schemas";
import {
  INGEST_MAX_PROCESSING_ATTEMPTS,
  INGEST_QUEUE_MAX_DELIVERIES,
  INGEST_PIPELINE_VERSION,
  PROCESSING_ATTEMPT_TIMEOUT,
  PROCESSING_LEASE_DURATION_MS,
} from "./config";

const storedPagesSchema = Schema.Array(pdfPageSchema);
const PUBLIC_FAILURE_MESSAGE = "The document could not be processed.";

export type IngestJobOutcome =
  | { readonly _tag: "Complete" }
  | { readonly _tag: "Retry"; readonly delaySeconds: number };

const COMPLETE_OUTCOME = { _tag: "Complete" } as const;

class ProcessingAttemptTimeoutError extends Data.TaggedError(
  "ProcessingAttemptTimeoutError",
)<{
  readonly retryable: true;
}> {}

function retryDelayForAttempt(attemptCount: number) {
  return Math.min(5 * 2 ** Math.max(attemptCount - 1, 0), 300);
}

function isRetryablePipelineError(error: unknown) {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  if (
    "retryable" in error &&
    typeof error.retryable === "boolean"
  ) {
    return error.retryable;
  }

  return "_tag" in error && error._tag === "StorageGetError";
}

export function runIngestJob(rawMessage: unknown, deliveryAttempt: number) {
  return Effect.gen(function* () {
    const documents = yield* DocumentRepo;
    const storage = yield* StorageService;
    const chunking = yield* ChunkingService;
    const embeddings = yield* EmbeddingService;
    const vectors = yield* VectorStoreService;

    const job = yield* Schema.decodeUnknownEffect(ingestJobSchema)(rawMessage);
    const processingToken = crypto.randomUUID();
    const now = Date.now();
    const claim = yield* documents.claimForProcessing({
      docId: job.docId,
      processingToken,
      now,
      leaseExpiresAt: now + PROCESSING_LEASE_DURATION_MS,
    });

    switch (claim._tag) {
      case "Terminal":
        return COMPLETE_OUTCOME;
      case "Missing":
        yield* Effect.logError("Queue job refers to a missing document").pipe(
          Effect.annotateLogs({
            method: "runIngestJob",
            docId: job.docId,
          }),
        );
        return COMPLETE_OUTCOME;
      case "Busy":
        return {
          _tag: "Retry",
          delaySeconds: claim.retryAfterSeconds,
        } as const;
      case "RetrySoon":
        return { _tag: "Retry", delaySeconds: 1 } as const;
      case "Claimed":
        break;
    }

    if (
      claim.pipelineVersion !== INGEST_PIPELINE_VERSION ||
      claim.attemptCount > INGEST_MAX_PROCESSING_ATTEMPTS
    ) {
      yield* documents.markFailed(
        job.docId,
        processingToken,
        PUBLIC_FAILURE_MESSAGE,
      );
      return COMPLETE_OUTCOME;
    }

    const processDocument = Effect.gen(function* () {
      const storedPages = yield* storage.getJson(claim.r2Key);
      const pages =
        yield* Schema.decodeUnknownEffect(storedPagesSchema)(storedPages);
      const chunks = yield* chunking.chunkPages(pages);
      const embedded = yield* embeddings.embedChunks(chunks);

      yield* vectors.indexChunks(
        embedded.map((chunk, chunkIndex) => ({
          id: `${job.docId}-${chunkIndex}`,
          embedding: chunk.embedding,
          metadata: { docId: job.docId, page: chunk.page, text: chunk.text },
        })),
      );

      return embedded.length;
    }).pipe(
      Effect.timeoutOrElse({
        duration: PROCESSING_ATTEMPT_TIMEOUT,
        orElse: () =>
          Effect.fail(new ProcessingAttemptTimeoutError({ retryable: true })),
      }),
    );

    return yield* processDocument.pipe(
      Effect.matchEffect({
        onFailure: (error) => {
          const canRetry =
            isRetryablePipelineError(error) &&
            claim.attemptCount < INGEST_MAX_PROCESSING_ATTEMPTS &&
            deliveryAttempt < INGEST_QUEUE_MAX_DELIVERIES;

          if (canRetry) {
            return documents
              .releaseForRetry(job.docId, processingToken)
              .pipe(
                Effect.map((released) =>
                  released
                    ? ({
                        _tag: "Retry",
                        delaySeconds: retryDelayForAttempt(claim.attemptCount),
                      } as const)
                    : COMPLETE_OUTCOME,
                ),
              );
          }

          return documents
            .markFailed(job.docId, processingToken, PUBLIC_FAILURE_MESSAGE)
            .pipe(Effect.as(COMPLETE_OUTCOME));
        },
        onSuccess: (chunkCount) =>
          documents
            .markReady(job.docId, processingToken, chunkCount)
            .pipe(Effect.as(COMPLETE_OUTCOME)),
      }),
    );
  });
}
