import { Schema } from "effect";
import { HttpApiSchema } from "effect/unstable/httpapi";

import { ChatRateLimitedError, ChatUnavailableError } from "./errors";

const MAX_QUESTION_LENGTH = 1000;

export const askQuestionPayloadSchema = Schema.Struct({
  conversationId: Schema.String,
  docId: Schema.String,
  question: Schema.Trim.check(
    Schema.isNonEmpty(),
    Schema.isMaxLength(MAX_QUESTION_LENGTH),
  ),
});

export type AskQuestionPayload = typeof askQuestionPayloadSchema.Type;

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
