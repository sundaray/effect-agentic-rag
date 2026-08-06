import { Effect, Stream } from "effect";
import { Atom } from "effect/unstable/reactivity";

import type { Answer, AskQuestionPayload } from "@/server/chat/schemas";
import { RagApiAtom } from "./api";
import { empty } from "effect/Record";

// One answer as it arrives: the text so far, and the pages it is based on
export interface AnswerProgress {
  readonly text: string;
  readonly pages: ReadonlyArray<number>;
}

const emptyAnswer: AnswerProgress = { text: "", pages: [] };

function nextAnswer(
  answer: AnswerProgress,
  event: Answer,
): AnswerProgress {
  return event.type === "token"
    ? { text: answer.text + event.text, pages: answer.pages }
    : { text: answer.text, pages: event.pages };
}

export const answerAtom = Atom.family((turnId: string) =>
  RagApiAtom.runtime.fn((payload: AskQuestionPayload) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const client = yield* RagApiAtom;
        const answerStream = yield* client.chat.askQuestion({ payload });
        return Stream.scan(answerStream, emptyAnswer, nextAnswer);
      }),
    ),
  ),
);
