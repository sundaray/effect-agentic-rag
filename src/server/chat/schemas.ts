import { Schema } from "effect";
import { HttpApiSchema } from "effect/unstable/httpapi";

import { ChatRateLimitedError, ChatUnavailableError } from "./errors";

const MAX_QUESTION_LENGTH = 1000;
export const MAX_CONVERSATION_TITLE_LENGTH = 100;

export const askQuestionPayloadSchema = Schema.Struct({
  conversationId: Schema.String,
  docId: Schema.String,
  question: Schema.Trim.check(
    Schema.isNonEmpty(),
    Schema.isMaxLength(MAX_QUESTION_LENGTH),
  ),
});

export type AskQuestionPayload = typeof askQuestionPayloadSchema.Type;

export const conversationTitleSchema = Schema.Trim.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(MAX_CONVERSATION_TITLE_LENGTH),
);

export const conversationSchema = Schema.Struct({
  id: Schema.String,
  docId: Schema.String,
  title: Schema.String,
  titleSource: Schema.Literals(["automatic", "manual"]),
  createdAt: Schema.Int,
  updatedAt: Schema.Int,
});

export type Conversation = typeof conversationSchema.Type;

export const conversationListSchema = Schema.Array(conversationSchema);

export const createConversationPayloadSchema = Schema.Struct({
  docId: Schema.String,
});

export const renameConversationPayloadSchema = Schema.Struct({
  docId: Schema.String,
  title: conversationTitleSchema,
});

export const deleteConversationPayloadSchema = Schema.Struct({
  docId: Schema.String,
});

export const deletedConversationSchema = Schema.Struct({
  id: Schema.String,
});

export const conversationHistoryMessageSchema = Schema.Struct({
  id: Schema.String,
  role: Schema.Literals(["user", "assistant"]),
  content: Schema.String,
  sourcePages: Schema.Array(Schema.Int),
  createdAt: Schema.Int,
});

export type ConversationHistoryMessage =
  typeof conversationHistoryMessageSchema.Type;

export const conversationHistorySchema = Schema.Array(
  conversationHistoryMessageSchema,
);

export const answerSourceSchema = Schema.Struct({
  type: Schema.tag("sources"),
  pages: Schema.Array(Schema.Int),
});

export const answerPartSchema = Schema.Struct({
  type: Schema.tag("token"),
  text: Schema.String,
});

export const answerSchema = Schema.Union([
  answerSourceSchema,
  answerPartSchema,
]);

export type Answer = typeof answerSchema.Type;

export const answerStreamSchema = HttpApiSchema.StreamSse({
  data: answerSchema,
  error: Schema.Union([ChatRateLimitedError, ChatUnavailableError]),
});
