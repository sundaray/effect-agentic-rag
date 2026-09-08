import { Clock, Crypto, Data, Effect, Match, Schema } from "effect";

import {
  EmbeddingError,
  EmbeddingService,
} from "../adapters/embedding-service";
import { ChunkingError, ChunkingService } from "../adapters/chunking-service";
import { ingestJobSchema } from "../adapters/queue-service";
import {
  StorageGetError,
  StorageObjectNotFoundError,
  StorageService,
} from "../adapters/storage-service";
import {
  VectorStoreError,
  VectorStoreService,
} from "../adapters/vector-store-service";
import { DocumentRepo, type ProcessingClaim } from "../document/repo";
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

type PipelineError =
  | StorageGetError
  | StorageObjectNotFoundError
  | Schema.SchemaError
  | ChunkingError
  | EmbeddingError
  | VectorStoreError
  | ProcessingAttemptTimeoutError;

type ClaimDecision =
  | IngestJobOutcome
  | {
      readonly _tag: "Continue";
      readonly claim: Extract<ProcessingClaim, { readonly _tag: "Claimed" }>;
    };

function retryDelayForAttempt(attemptCount: number) {
  return Math.min(5 * 2 ** Math.max(attemptCount - 1, 0), 300);
}

const isRetryablePipelineError = Match.typeTags<PipelineError, boolean>()({
  StorageGetError: () => true,
  StorageObjectNotFoundError: () => false,
  SchemaError: () => false,
  ChunkingError: () => false,
  EmbeddingError: (error) => error.retryable,
  VectorStoreError: (error) => error.retryable,
  ProcessingAttemptTimeoutError: (error) => error.retryable,
});

export function runIngestJob(rawMessage: unknown, deliveryAttempt: number) {
  return Effect.gen(function* () {
    const documents = yield* DocumentRepo;
    const storage = yield* StorageService;
    const chunking = yield* ChunkingService;
    const embeddings = yield* EmbeddingService;
    const vectors = yield* VectorStoreService;
    const cryptoService = yield* Crypto.Crypto;

    const job = yield* Schema.decodeUnknownEffect(ingestJobSchema)(rawMessage);
    const processingToken = yield* cryptoService.randomUUIDv4;
    const now = yield* Clock.currentTimeMillis;
    const claim = yield* documents.claimForProcessing({
      docId: job.docId,
      processingToken,
      now,
      leaseExpiresAt: now + PROCESSING_LEASE_DURATION_MS,
    });

    const decision: ClaimDecision = yield* Match.value(claim).pipe(
      Match.discriminatorsExhaustive("_tag")({
        Terminal: () => Effect.succeed(COMPLETE_OUTCOME),
        Missing: () =>
          Effect.logError("Queue job refers to a missing document").pipe(
            Effect.annotateLogs({
              method: "runIngestJob",
              docId: job.docId,
            }),
            Effect.as(COMPLETE_OUTCOME),
          ),
        Busy: (busyClaim) =>
          Effect.succeed({
            _tag: "Retry",
            delaySeconds: busyClaim.retryAfterSeconds,
          } as const),
        RetrySoon: () =>
          Effect.succeed({ _tag: "Retry", delaySeconds: 1 } as const),
        Claimed: (claimed) =>
          Effect.succeed({ _tag: "Continue", claim: claimed } as const),
      }),
    );

    if (decision._tag !== "Continue") {
      return decision;
    }

    const claimed = decision.claim;

    if (
      claimed.pipelineVersion !== INGEST_PIPELINE_VERSION ||
      claimed.attemptCount > INGEST_MAX_PROCESSING_ATTEMPTS
    ) {
      yield* documents.markFailed(
        job.docId,
        processingToken,
        PUBLIC_FAILURE_MESSAGE,
      );
      return COMPLETE_OUTCOME;
    }

    const processDocument = Effect.gen(function* () {
      const storedPages = yield* storage.getJson(claimed.r2Key);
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
            claimed.attemptCount < INGEST_MAX_PROCESSING_ATTEMPTS &&
            deliveryAttempt < INGEST_QUEUE_MAX_DELIVERIES;

          if (canRetry) {
            return documents
              .releaseForRetry(job.docId, processingToken)
              .pipe(
                Effect.map((released) =>
                  released
                    ? ({
                        _tag: "Retry",
                        delaySeconds: retryDelayForAttempt(
                          claimed.attemptCount,
                        ),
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
