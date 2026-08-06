import { Context, Effect, Layer, Result, Stream } from "effect";
import { AiError, LanguageModel } from "effect/unstable/ai";

export interface ChatMessage {
  readonly role: "system" | "user";
  readonly content: string;
}

/* ============================================================
 * 1. DEFINITION
 * ============================================================ */
export class ChatCompletionService extends Context.Service<
  ChatCompletionService,
  {
    streamAnswer: (
      messages: ReadonlyArray<ChatMessage>,
    ) => Stream.Stream<string, AiError.AiError>;
  }
>()("rag/ChatCompletionService") {}

/* ============================================================
 * 2. IMPLEMENTATION
 * ============================================================ */
export const chatCompletionServiceLive = Layer.effect(
  ChatCompletionService,
  Effect.gen(function* () {
    const services = yield* Effect.context<LanguageModel.LanguageModel>();
    function streamAnswer(messages: ReadonlyArray<ChatMessage>) {
      return LanguageModel.streamText({ prompt: messages }).pipe(
        Stream.filterMap((part) =>
          part.type === "text-delta"
            ? Result.succeed(part.delta)
            : Result.fail(part),
        ),

        Stream.tapError((error) =>
          Effect.logError("OPENAI chat completion failed", error).pipe(
            Effect.annotateLogs({
              method: "ChatCompletionService.streamAnswer",
              retryable: error.isRetryable,
            }),
          ),
        ),
        Stream.provideContext(services),
      );
    }
    return ChatCompletionService.of({ streamAnswer });
  }),
);
