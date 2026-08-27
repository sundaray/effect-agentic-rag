import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";

import {
  ChatDocumentNotFoundError,
  ChatRateLimitedError,
  ChatUnavailableError,
  DocumentIndexingFailedError,
  DocumentNotReadyError,
} from "./errors";
import { answerStreamSchema, askQuestionPayloadSchema } from "./schemas";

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

export const chatGroup = HttpApiGroup.make("chat")
  .add(askQuestionEndpoint)
  .prefix("/api/chat");
