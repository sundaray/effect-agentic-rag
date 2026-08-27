import { Option } from "effect";
import { AsyncResult, type Atom } from "effect/unstable/reactivity";

import { answerAtom } from "@/atoms/chat";
import { composerMessages } from "./chat-composer";
import type { AnswerState } from "./chat-turn";

export type AnswerResult =
  ReturnType<typeof answerAtom> extends Atom.Atom<infer Value> ? Value : never;

function textSoFar(result: AnswerResult): string {
  return Option.match(AsyncResult.value(result), {
    onNone: () => "",
    onSome: (answer) => answer.text,
  });
}

export function answerState(result: AnswerResult): AnswerState {
  const text = textSoFar(result);

  const failed = (message: string): AnswerState =>
    text === "" ? { kind: "error", message } : { kind: "error", message, text };

  return (
    AsyncResult.builder(result)
      .onInitial((): AnswerState => ({ kind: "thinking" }))
      .onInterrupt(
        (_interruptors, failure): AnswerState => ({
          kind: "stopped",
          text: textSoFar(failure),
        }),
      )
      .onErrorTag("ChatDocumentNotFoundError", () =>
        failed(composerMessages.documentNotFound),
      )
      .onErrorTag("DocumentNotReadyError", () =>
        failed(composerMessages.stillIndexing),
      )
      .onErrorTag("DocumentIndexingFailedError", () =>
        failed(composerMessages.indexingFailed),
      )
      .onErrorTag("ChatRateLimitedError", () =>
        failed(composerMessages.rateLimited),
      )
      .onErrorTag("ChatUnavailableError", () => failed(composerMessages.failed))
      .onErrorTag("HttpClientError", () => failed(composerMessages.network))
      .onErrorTag(["SchemaError", "Retry", "NoSuchElementError"], () =>
        failed(composerMessages.failed),
      )
      .onDefect(() => failed(composerMessages.failed))
      .onSuccess(
        (answer, success): AnswerState =>
          success.waiting
            ? { kind: "streaming", text: answer.text }
            : { kind: "complete", text: answer.text, pages: answer.pages },
      )
      .exhaustive()
  );
}
