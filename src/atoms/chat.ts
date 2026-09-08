import { Duration, Effect, Stream } from "effect";
import { Atom } from "effect/unstable/reactivity";

import type { Answer, AskQuestionPayload } from "@/server/chat/schemas";
import { RagApiAtom } from "./api";

const IDLE_TTL = Duration.seconds(5);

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
  RagApiAtom.runtime.fn(
    (payload: AskQuestionPayload) =>
      Stream.unwrap(
        Effect.gen(function* () {
          const client = yield* RagApiAtom;
          const answerStream = yield* client.chat.askQuestion({ payload });
          return Stream.scan(answerStream, emptyAnswer, nextAnswer);
        }),
      ),
    { reactivityKeys: ["conversations"] },
  ),
);

export const createConversationAtom = RagApiAtom.mutation(
  "chat",
  "createConversation",
);

export const renameConversationAtom = RagApiAtom.mutation(
  "chat",
  "renameConversation",
);

export const deleteConversationAtom = RagApiAtom.mutation(
  "chat",
  "deleteConversation",
);

export const conversationListAtom = Atom.family((docId: string) =>
  RagApiAtom.query("chat", "listConversations", {
    params: { docId },
    reactivityKeys: ["conversations"],
    serializationKey: docId,
  }).pipe(Atom.setIdleTTL(IDLE_TTL)),
);

const conversationHistoryByIdAtom = Atom.family((conversationId: string) =>
  Atom.family((docId: string) =>
    RagApiAtom.query("chat", "getConversationHistory", {
      params: { conversationId },
      query: { docId },
      serializationKey: `${docId}:${conversationId}`,
    }).pipe(Atom.setIdleTTL(IDLE_TTL)),
  ),
);

export function conversationHistoryAtom(
  conversationId: string,
  docId: string,
) {
  return conversationHistoryByIdAtom(conversationId)(docId);
}
