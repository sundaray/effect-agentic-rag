import {
  Array as Arr,
  Context,
  Data,
  Duration,
  Effect,
  Layer,
  Schedule,
} from "effect";
import { AiError, EmbeddingModel } from "effect/unstable/ai";

export interface TextChunk {
  readonly text: string;
  readonly page: number;
}

export interface EmbeddedChunk {
  readonly embedding: ReadonlyArray<number>;
  readonly text: string;
  readonly page: number;
}

const ERROR_MODULE = "EmbeddingService";

export class EmbeddingError extends Data.TaggedError("EmbeddingError")<{
  readonly operation: string;
  readonly retryable: boolean;
  readonly rateLimited: boolean;
  readonly timedOut: boolean;
  readonly cause: string;
}> {}

function embeddingFailure(operation: string) {
  return (error: AiError.AiError) =>
    new EmbeddingError({
      operation,
      retryable: error.isRetryable,
      rateLimited: error.reason._tag === "RateLimitError",
      timedOut: error.module === ERROR_MODULE,
      cause: error.message,
    });
}

function embeddingTimeout(method: string, duration: string) {
  return AiError.make({
    module: ERROR_MODULE,
    method,
    reason: new AiError.InternalProviderError({
      description: `No response within ${duration}`,
    }),
  });
}

const MAX_RETRY_ATTEMPTS = 2;

const EMBED_CHUNKS_RETRY_BUDGET = Duration.seconds(10);
const EMBED_QUERY_RETRY_BUDGET = Duration.seconds(2);

const EMBED_CHUNKS_MAX_RETRY_ELAPSED = Duration.seconds(20);
const EMBED_QUERY_MAX_RETRY_ELAPSED = Duration.seconds(4);

function retrySchedule(maxElapsed: Duration.Duration) {
  return Schedule.exponential("500 millis").pipe(
    Schedule.jittered,
    Schedule.setInputType<AiError.AiError>(),
    Schedule.modifyDelay(({ input, duration }) =>
      Effect.succeed(input.retryAfter ?? duration),
    ),
    Schedule.upTo({ duration: maxElapsed }),
  );
}

function withinRetryBudget(budget: Duration.Duration) {
  return (error: AiError.AiError) =>
    error.isRetryable &&
    (error.retryAfter === undefined ||
      Duration.isLessThanOrEqualTo(error.retryAfter, budget));
}

function retryPolicy(budget: Duration.Duration, maxElapsed: Duration.Duration) {
  return {
    times: MAX_RETRY_ATTEMPTS,
    schedule: retrySchedule(maxElapsed),
    while: withinRetryBudget(budget),
  };
}

const embedChunksRetryPolicy = retryPolicy(
  EMBED_CHUNKS_RETRY_BUDGET,
  EMBED_CHUNKS_MAX_RETRY_ELAPSED,
);

const embedQueryRetryPolicy = retryPolicy(
  EMBED_QUERY_RETRY_BUDGET,
  EMBED_QUERY_MAX_RETRY_ELAPSED,
);

function retryAfterLabel(error: AiError.AiError) {
  return error.retryAfter === undefined
    ? undefined
    : Duration.format(error.retryAfter);
}

export class EmbeddingService extends Context.Service<
  EmbeddingService,
  {
    embedChunks: (
      chunks: ReadonlyArray<TextChunk>,
    ) => Effect.Effect<ReadonlyArray<EmbeddedChunk>, EmbeddingError>;

    embedQuery: (
      query: string,
    ) => Effect.Effect<ReadonlyArray<number>, EmbeddingError>;
  }
>()("rag/EmbeddingService") {}

const EMBEDDING_BATCH_SIZE = 100;
const EMBEDDING_BATCH_CONCURRENCY = 2;
const EMBED_CHUNKS_TIMEOUT = "30 seconds";
const EMBED_QUERY_TIMEOUT = "10 seconds";

export const embeddingServiceLive = Layer.effect(
  EmbeddingService,
  Effect.gen(function* () {
    const model = yield* EmbeddingModel.EmbeddingModel;

    function embedBatch(batch: ReadonlyArray<TextChunk>) {
      return model.embedMany(batch.map((chunk) => chunk.text)).pipe(
        Effect.timeoutOrElse({
          duration: EMBED_CHUNKS_TIMEOUT,
          orElse: () =>
            Effect.fail(embeddingTimeout("embedChunks", EMBED_CHUNKS_TIMEOUT)),
        }),
        Effect.retry(embedChunksRetryPolicy),
        Effect.map((response) =>
          batch.map((chunk, index) => ({
            embedding: response.embeddings[index].vector,
            text: chunk.text,
            page: chunk.page,
          })),
        ),
      );
    }

    function embedChunks(chunks: ReadonlyArray<TextChunk>) {
      const batches = Arr.chunksOf(chunks, EMBEDDING_BATCH_SIZE);

      return Effect.forEach(batches, embedBatch, {
        concurrency: EMBEDDING_BATCH_CONCURRENCY,
      }).pipe(
        Effect.map((embeddingBatches) => embeddingBatches.flat()),
        Effect.tapError((error) =>
          Effect.logError("OpenAI embedding failed", error).pipe(
            Effect.annotateLogs({
              method: "EmbeddingService.embedChunks",
              chunkCount: chunks.length,
              batchCount: batches.length,
              module: error.module,
              reason: error.reason._tag,
              retryable: error.isRetryable,
              retryAfter: retryAfterLabel(error),
            }),
          ),
        ),
        Effect.mapError(embeddingFailure("embedChunks")),
      );
    }

    function embedQuery(query: string) {
      return model.embed(query).pipe(
        Effect.timeoutOrElse({
          duration: EMBED_QUERY_TIMEOUT,
          orElse: () =>
            Effect.fail(embeddingTimeout("embedQuery", EMBED_QUERY_TIMEOUT)),
        }),
        Effect.retry(embedQueryRetryPolicy),
        Effect.map((response) => response.vector),
        Effect.tapError((error) =>
          Effect.logError("OpenAI embedding failed", error).pipe(
            Effect.annotateLogs({
              method: "EmbeddingService.embedQuery",
              module: error.module,
              reason: error.reason._tag,
              retryable: error.isRetryable,
              retryAfter: retryAfterLabel(error),
            }),
          ),
        ),
        Effect.mapError(embeddingFailure("embedQuery")),
      );
    }

    return EmbeddingService.of({ embedChunks, embedQuery });
  }),
);
