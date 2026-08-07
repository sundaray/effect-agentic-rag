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
  // The text that had already arrived when the result settled. A failure
  // carries the last success along with its cause, so this survives it.
  const text = textSoFar(result);

  // A failure with no text is reported without one, and that absence is the
  // signal the page acts on: a question that produced nothing never really got
  // asked, so the page takes it back rather than leaving it in the thread.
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
      // The browser never reached the Worker, which is the one failure the
      // reader can act on themselves.
      .onErrorTag("HttpClientError", () => failed(composerMessages.network))
      // A malformed event, a retry directive this app never sends, or a stream
      // that ended without a single value. All are bugs rather than answers, and
      // none of them change what the reader can do about it.
      .onErrorTag(["SchemaError", "Retry", "NoSuchElementError"], () =>
        failed(composerMessages.failed),
      )
      .onDefect(() => failed(composerMessages.failed))
      // `pages` only lands with the last event of the stream, so a waiting
      // answer has nothing to show yet and the footer appears when the answer
      // finishes rather than jumping in ahead of it.
      .onSuccess(
        (answer, success): AnswerState =>
          success.waiting
            ? { kind: "streaming", text: answer.text }
            : { kind: "complete", text: answer.text, pages: answer.pages },
      )
      .exhaustive()
  );
}
