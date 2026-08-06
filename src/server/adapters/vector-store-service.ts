import { Context, Data, Effect, Layer, Schedule } from "effect";
import type { Vectorize } from "@cloudflare/workers-types";

export interface IndexedChunk {
  readonly id: string;
  readonly embedding: ReadonlyArray<number>;
  readonly metadata: {
    readonly docId: string;
    readonly page: number;
    readonly text: string;
  };
}

export interface RetrievedChunk {
  readonly text: string;
  readonly page: number;
  readonly score: number;
}

/* ============================================================
 * Errors
 * ============================================================ */
export class VectorStoreError extends Data.TaggedError("VectorStoreError")<{
  readonly operation: string;
  readonly retryable: boolean;
  readonly cause: string;
}> {}

/* ============================================================
 * 1. DEFINITION
 * ============================================================ */
export class VectorStoreService extends Context.Service<
  VectorStoreService,
  {
    indexChunks: (
      chunks: ReadonlyArray<IndexedChunk>,
    ) => Effect.Effect<string, VectorStoreError>;
    retrieveChunks: (
      docId: string,
      queryVector: ReadonlyArray<number>,
      topK?: number,
    ) => Effect.Effect<ReadonlyArray<RetrievedChunk>, VectorStoreError>;
  }
>()("rag/VectorStoreService") {}

/* ============================================================
 * 2. IMPLEMENTATION
 * ============================================================ */

// Vectorize caps topK at 50 whenever full metadata is returned
const MAX_TOP_K = 50;

// Weak matches are filler: they cost prompt tokens and give the model something
// irrelevant to work around. Deliberately low, because a threshold set too high
// makes the answer claim the document does not cover what it plainly does.
const MIN_SIMILARITY_SCORE = 0.3;

// Jittered so concurrent consumers do not retry in lockstep after a shared failure
const vectorStoreRetryPolicy = {
  times: 2,
  schedule: Schedule.exponential("500 millis").pipe(Schedule.jittered),
};

// Bounded so an attempt plus its retries stays well inside the ingestion
// attempt budget, which in turn has to finish before the processing lease expires
const VECTOR_STORE_TIMEOUT = "30 seconds";

function timeoutFailure(operation: string) {
  return () =>
    Effect.fail(
      new VectorStoreError({
        operation,
        retryable: true,
        cause: `No response within ${VECTOR_STORE_TIMEOUT}`,
      }),
    );
}

export function vectorStoreServiceLive(index: Vectorize) {
  // ============================================
  // Upsert chunk vectors; returns the async mutation id
  // ============================================
  function indexChunks(chunks: ReadonlyArray<IndexedChunk>) {
    return Effect.tryPromise({
      try: () =>
        index.upsert(
          chunks.map((chunk) => ({
            id: chunk.id,
            values: [...chunk.embedding],
            metadata: {
              docId: chunk.metadata.docId,
              page: chunk.metadata.page,
              text: chunk.metadata.text,
            },
          })),
        ),
      catch: (error) =>
        new VectorStoreError({
          operation: "indexChunks",
          retryable: true,
          cause: String(error),
        }),
    }).pipe(
      Effect.timeoutOrElse({
        duration: VECTOR_STORE_TIMEOUT,
        orElse: timeoutFailure("indexChunks"),
      }),
      Effect.retry(vectorStoreRetryPolicy),
      Effect.map((mutation) => mutation.mutationId),
      Effect.tapError((error) =>
        Effect.logError("Vectorize operation failed", error).pipe(
          Effect.annotateLogs({
            method: "VectorStoreService.indexChunks",
            chunkCount: chunks.length,
          }),
        ),
      ),
    );
  }

  // ============================================
  // Similarity search, namespaced by docId metadata
  // ============================================
  function retrieveChunks(
    docId: string,
    queryVector: ReadonlyArray<number>,
    topK: number = 4,
  ) {
    const boundedTopK = Math.min(Math.max(Math.trunc(topK), 1), MAX_TOP_K);

    return Effect.tryPromise({
      try: () =>
        index.query([...queryVector], {
          topK: boundedTopK,
          returnMetadata: "all",
          filter: { docId },
        }),
      catch: (error) =>
        new VectorStoreError({
          operation: "retrieveChunks",
          retryable: true,
          cause: String(error),
        }),
    }).pipe(
      Effect.timeoutOrElse({
        duration: VECTOR_STORE_TIMEOUT,
        orElse: timeoutFailure("retrieveChunks"),
      }),
      Effect.retry(vectorStoreRetryPolicy),
      Effect.map((results) =>
        results.matches
          .map((match) => ({
            text: String(match.metadata?.text ?? ""),
            page: Number(match.metadata?.page ?? 0),
            score: match.score,
          }))
          .filter((chunk) => chunk.score >= MIN_SIMILARITY_SCORE),
      ),
      Effect.tapError((error) =>
        Effect.logError("Vectorize operation failed", error).pipe(
          Effect.annotateLogs({
            method: "VectorStoreService.retrieveChunks",
            docId,
            topK: boundedTopK,
          }),
        ),
      ),
    );
  }

  return Layer.succeed(
    VectorStoreService,
    VectorStoreService.of({ indexChunks, retrieveChunks }),
  );
}
