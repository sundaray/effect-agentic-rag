import { Effect, Schema } from "effect";

export class DocumentNotFoundError extends Schema.TaggedErrorClass<DocumentNotFoundError>()(
  "DocumentNotFoundError",
  {
    docId: Schema.String,
    message: Schema.String.pipe(
      Schema.withConstructorDefault(
        Effect.succeed("The document could not be found."),
      ),
    ),
  },
  { httpApiStatus: 404 },
) {}

const ingestFailedMessage = "Embedding failed. Please try again.";

export class IdempotencyConflictError extends Schema.TaggedErrorClass<IdempotencyConflictError>()(
  "IdempotencyConflictError",
  {
    message: Schema.String.pipe(
      Schema.withConstructorDefault(Effect.succeed(ingestFailedMessage)),
    ),
  },
  { httpApiStatus: 409 },
) {}

export class IngestRetryableError extends Schema.TaggedErrorClass<IngestRetryableError>()(
  "IngestRetryableError",
  {
    message: Schema.String.pipe(
      Schema.withConstructorDefault(Effect.succeed(ingestFailedMessage)),
    ),
  },
  { httpApiStatus: 503 },
) {}

export class DocumentDbError extends Schema.TaggedErrorClass<DocumentDbError>()(
  "DocumentDbError",
  {
    message: Schema.String.pipe(
      Schema.withConstructorDefault(
        Effect.succeed(
          "The document status could not be read. Please try again.",
        ),
      ),
    ),
  },
  {
    httpApiStatus: 500,
  },
) {}
