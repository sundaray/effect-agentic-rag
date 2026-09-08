import { Effect, Schema } from "effect";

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

export class ConversationNotFoundError extends Schema.TaggedErrorClass<ConversationNotFoundError>()(
  "ConversationNotFoundError",
  {
    conversationId: Schema.String,
    message: Schema.String.pipe(
      Schema.withConstructorDefault(
        Effect.succeed("We could not find this conversation."),
      ),
    ),
  },
  { httpApiStatus: 404 },
) {}
