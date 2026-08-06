import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";

import {
  ChatDocumentNotFoundError,
  ChatRateLimitedError,
  ChatUnavailableError,
  DocumentIndexingFailedError,
  DocumentNotReadyError,
} from "./errors";
import { answerStreamSchema, askQuestionPayloadSchema } from "./schemas";

// POST /api/chat - ask one question about one document, stream the answer.
//
// The last two errors also appear inside the stream schema. Which position a
// failure arrives in depends only on whether the first byte has been written,
// so both have to be declared.
export const askQuestionEndpoint = HttpApiEndpoint.post("askQuestion", "/", {
  payload: askQuestionPayloadSchema,
  success: answerStreamSchema,
  error: [
    ChatDocumentNotFoundError,
    DocumentNotReadyError,
    DocumentIndexingFailedError,
    ChatRateLimitedError,
    ChatUnavailableError,
  ],
});

// The chat sub-domain group
export const chatGroup = HttpApiGroup.make("chat")
  .add(askQuestionEndpoint)
  .prefix("/api/chat");
