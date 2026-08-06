import { Effect, Schema } from "effect";

// 404 - GET status/:docId for an unknown document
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

// Both ingest failures read the same to the user. Neither one is something
// they can act on differently, and the idempotency key is an implementation
// detail they never see. The tags and status codes still tell them apart on
// the wire, which is where the difference actually matters.
const ingestFailedMessage = "Embedding failed. Please try again.";

// 409 - One idempotency key was reused for different content
export class IdempotencyConflictError extends Schema.TaggedErrorClass<IdempotencyConflictError>()(
  "IdempotencyConflictError",
  {
    message: Schema.String.pipe(
      Schema.withConstructorDefault(Effect.succeed(ingestFailedMessage)),
    ),
  },
  { httpApiStatus: 409 },
) {}

// 503 - Durable acceptance did not complete, so the same request can retry
export class IngestRetryableError extends Schema.TaggedErrorClass<IngestRetryableError>()(
  "IngestRetryableError",
  {
    message: Schema.String.pipe(
      Schema.withConstructorDefault(Effect.succeed(ingestFailedMessage)),
    ),
  },
  { httpApiStatus: 503 },
) {}

// 500 - D1 read failure on the document status endpoint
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
