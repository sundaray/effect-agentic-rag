import { Effect, Schema } from "effect";

/* ============================================================
 * The document cannot answer
 * ============================================================ */

// 404 - POST /api/chat for a docId that was never created
export class ChatDocumentNotFoundError extends Schema.TaggedErrorClass<ChatDocumentNotFoundError>()(
  "ChatDocumentNotFoundError",
  {
    docId: Schema.String,
    message: Schema.String.pipe(
      Schema.withConstructorDefault(
        Effect.succeed("We could not find this document."),
      ),
    ),
  },
  { httpApiStatus: 404 },
) {}

// 409 - The document exists but is still pending or processing
export class DocumentNotReadyError extends Schema.TaggedErrorClass<DocumentNotReadyError>()(
  "DocumentNotReadyError",
  {
    docId: Schema.String,
    message: Schema.String.pipe(
      Schema.withConstructorDefault(
        Effect.succeed("This document is still being indexed."),
      ),
    ),
  },
  { httpApiStatus: 409 },
) {}

// 409 - Ingestion reached `failed`, so there are no vectors to search
export class DocumentIndexingFailedError extends Schema.TaggedErrorClass<DocumentIndexingFailedError>()(
  "DocumentIndexingFailedError",
  {
    docId: Schema.String,
    message: Schema.String.pipe(
      Schema.withConstructorDefault(
        Effect.succeed("This document could not be indexed."),
      ),
    ),
  },
  { httpApiStatus: 409 },
) {}

/* ============================================================
 * The answer failed
 *
 * These two are the only ones that can also arrive mid-stream, once the
 * response body is already open. The three above are all decided before a
 * single token is written.
 * ============================================================ */

// 429 - The provider rate limited us. Distinct from the failure below because
// waiting is the action, and waiting works.
export class ChatRateLimitedError extends Schema.TaggedErrorClass<ChatRateLimitedError>()(
  "ChatRateLimitedError",
  {
    message: Schema.String.pipe(
      Schema.withConstructorDefault(
        Effect.succeed(
          "Too many questions at once. Wait a few seconds and try again.",
        ),
      ),
    ),
  },
  { httpApiStatus: 429 },
) {}

// 503 - Every other answer failure. Retrieval, embedding, and the model all
// collapse into one message: the reader cannot act differently on any of them,
// and the tags still tell them apart on the wire.
export class ChatUnavailableError extends Schema.TaggedErrorClass<ChatUnavailableError>()(
  "ChatUnavailableError",
  {
    message: Schema.String.pipe(
      Schema.withConstructorDefault(
        Effect.succeed("We could not answer that. Please try again."),
      ),
    ),
  },
  { httpApiStatus: 503 },
) {}
