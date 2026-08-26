import { Schema } from "effect";
import { HttpApiSchema } from "effect/unstable/httpapi";

import { ChatRateLimitedError, ChatUnavailableError } from "./errors";

// Mirrors MAX_QUESTION_LENGTH on the chat page. The client check is a courtesy
// to the reader; this is the one that counts.
const MAX_QUESTION_LENGTH = 1000;

// POST /api/chat - JSON body
export const askQuestionPayloadSchema = Schema.Struct({
  conversationId: Schema.String,
  docId: Schema.String,
  // Trimmed before it is measured, so a question made of spaces is empty
  // rather than forty characters long.
  question: Schema.Trim.check(
    Schema.isNonEmpty(),
    Schema.isMaxLength(MAX_QUESTION_LENGTH),
  ),
});

export type AskQuestionPayload = typeof askQuestionPayloadSchema.Type;

/* ============================================================
 * The streamed answer
 * ============================================================ */

// The pages the answer drew on, sent after the answer text.
export const answerSourceSchema = Schema.Struct({
  type: Schema.tag("sources"),
  pages: Schema.Array(Schema.Int),
});

// One piece of answer text.
export const answerPartSchema = Schema.Struct({
  type: Schema.tag("token"),
  text: Schema.String,
});

export const answerSchema = Schema.Union([
  answerSourceSchema,
  answerPartSchema,
]);

export type Answer = typeof answerSchema.Type;

// Only the two failures that can happen after the response has started belong
// in `error`. The three document checks all resolve before the first byte, so
// they stay ordinary HTTP responses and live on the endpoint instead.
export const answerStreamSchema = HttpApiSchema.StreamSse({
  data: answerSchema,
  error: Schema.Union([ChatRateLimitedError, ChatUnavailableError]),
});
