import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";

import {
  ChatDocumentNotFoundError,
  ChatRateLimitedError,
  ChatUnavailableError,
  ConversationNotFoundError,
  DocumentIndexingFailedError,
  DocumentNotReadyError,
} from "./errors";
import {
  answerStreamSchema,
  askQuestionPayloadSchema,
  conversationListSchema,
  conversationSchema,
  conversationHistorySchema,
  createConversationPayloadSchema,
  deleteConversationPayloadSchema,
  deletedConversationSchema,
  renameConversationPayloadSchema,
} from "./schemas";

export const createConversationEndpoint = HttpApiEndpoint.post(
  "createConversation",
  "/conversations",
  {
    payload: createConversationPayloadSchema,
    success: conversationSchema,
    error: [
      ChatDocumentNotFoundError,
      DocumentNotReadyError,
      DocumentIndexingFailedError,
      ChatUnavailableError,
    ],
  },
);

export const listConversationsEndpoint = HttpApiEndpoint.get(
  "listConversations",
  "/documents/:docId/conversations",
  {
    params: { docId: Schema.String },
    success: conversationListSchema,
    error: [ChatUnavailableError],
  },
);

export const renameConversationEndpoint = HttpApiEndpoint.patch(
  "renameConversation",
  "/conversations/:conversationId",
  {
    params: { conversationId: Schema.String },
    payload: renameConversationPayloadSchema,
    success: conversationSchema,
    error: [ConversationNotFoundError, ChatUnavailableError],
  },
);

export const deleteConversationEndpoint = HttpApiEndpoint.delete(
  "deleteConversation",
  "/conversations/:conversationId",
  {
    params: { conversationId: Schema.String },
    payload: deleteConversationPayloadSchema,
    success: deletedConversationSchema,
    error: [ConversationNotFoundError, ChatUnavailableError],
  },
);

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

export const conversationHistoryEndpoint = HttpApiEndpoint.get(
  "getConversationHistory",
  "/:conversationId/messages",
  {
    params: { conversationId: Schema.String },
    query: { docId: Schema.String },
    success: conversationHistorySchema,
    error: [ChatUnavailableError],
  },
);

export const chatGroup = HttpApiGroup.make("chat")
  .add(createConversationEndpoint)
  .add(listConversationsEndpoint)
  .add(renameConversationEndpoint)
  .add(deleteConversationEndpoint)
  .add(askQuestionEndpoint)
  .add(conversationHistoryEndpoint)
  .prefix("/api/chat");
