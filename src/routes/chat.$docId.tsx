import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Match } from "effect";
import { Atom, AsyncResult } from "effect/unstable/reactivity";
import { FileUpIcon, MenuIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  answerAtom,
  conversationHistoryAtom,
  createConversationAtom,
} from "@/atoms/chat";
import { documentStatusAtom } from "@/atoms/document";
import { answerState } from "@/components/chat/answer-state";
import {
  ChatComposer,
  composerMessages,
  type ChatComposerState,
} from "@/components/chat/chat-composer";
import { ChatTurn, type AnswerState } from "@/components/chat/chat-turn";
import { ChatSidebar } from "@/components/chat/chat-sidebar";
import { buttonVariants } from "@/components/ui/button";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import {
  readLastConversationId,
  rememberConversation,
} from "@/lib/conversation-storage";
import type { ConversationHistoryMessage } from "@/server/chat/schemas";
import type { DocumentStatus } from "@/server/document/schemas";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";

export const Route = createFileRoute("/chat/$docId")({
  component: ChatEntryPage,
});

const MAX_QUESTION_LENGTH = 1000;

const NO_TURN = "";

type Turn = {
  readonly id: string;
  readonly question: string;
};

type SavedTurn = Turn & {
  readonly answer: AnswerState;
};

type HistoryState =
  | { readonly kind: "loading" }
  | { readonly kind: "error" }
  | { readonly kind: "ready"; readonly turns: ReadonlyArray<SavedTurn> };

function ChatEntryPage() {
  const { docId } = Route.useParams();
  const navigate = Route.useNavigate();
  const createConversation = useAtomSet(createConversationAtom, {
    mode: "promiseExit",
  });
  const started = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const existing = readLastConversationId(docId);
    if (existing !== null) {
      void navigate({
        to: "/chat/$docId/$conversationId",
        params: { docId, conversationId: existing },
        replace: true,
      });
      return;
    }

    void createConversation({
      payload: { docId },
      reactivityKeys: ["conversations"],
    }).then((exit) => {
      if (exit._tag === "Failure") {
        setFailed(true);
        return;
      }

      rememberConversation(docId, exit.value.id);
      void navigate({
        to: "/chat/$docId/$conversationId",
        params: { docId, conversationId: exit.value.id },
        replace: true,
      });
    });
  }, [createConversation, docId, navigate]);

  return (
    <main className="grid min-h-svh place-items-center bg-background px-6 text-sm text-muted-foreground">
      {failed ? (
        <div className="flex flex-col items-center gap-3 text-center">
          <p>A new chat could not be created for this document.</p>
          <Link
            to="/embed"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Add a PDF
          </Link>
        </div>
      ) : (
        "Opening chat…"
      )}
    </main>
  );
}

export function ChatPage({
  docId,
  conversationId,
}: {
  readonly docId: string;
  readonly conversationId: string;
}) {
  useEffect(() => {
    rememberConversation(docId, conversationId);
  }, [conversationId, docId]);

  const statusResult = useAtomValue(documentStatusAtom(docId));
  const historyResult = useAtomValue(
    conversationHistoryAtom(conversationId, docId),
  );

  const historyState = AsyncResult.builder(historyResult)
    .onInitial((): HistoryState => ({ kind: "loading" }))
    .onFailure((): HistoryState => ({ kind: "error" }))
    .onSuccess(
      (messages): HistoryState => ({
        kind: "ready",
        turns: savedTurns(messages),
      }),
    )
    .exhaustive();

  const [turns, setTurns] = useState<ReadonlyArray<Turn>>([]);
  const [question, setQuestion] = useState("");
  const [composerError, setComposerError] = useState<string>();

  const [nextTurnId, setNextTurnId] = useState(() => crypto.randomUUID());
  const startNextAnswer = useAtomSet(answerAtom(nextTurnId));

  const liveTurn = turns.at(-1);
  const liveAtom = answerAtom(liveTurn?.id ?? NO_TURN);
  const liveResult = useAtomValue(liveAtom);
  const stopLiveAnswer = useAtomSet(liveAtom);

  const liveAnswer =
    liveTurn === undefined ? undefined : answerState(liveResult);
  const liveAnswerKind = liveAnswer?.kind;

  const unanswered =
    liveTurn !== undefined &&
    liveAnswer?.kind === "error" &&
    liveAnswer.text === undefined
      ? { turn: liveTurn, message: liveAnswer.message }
      : undefined;

  const visibleTurns = unanswered === undefined ? turns : turns.slice(0, -1);
  const composerQuestion =
    unanswered === undefined ? question : unanswered.turn.question;
  const composerMessage =
    unanswered === undefined ? composerError : unanswered.message;

  const withoutUnanswered = (current: ReadonlyArray<Turn>) =>
    unanswered === undefined
      ? current
      : current.filter((turn) => turn.id !== unanswered.turn.id);

  const fileName = AsyncResult.builder(statusResult)
    .onSuccess((status) => status.fileName)
    .orElse(() => undefined);

  const blocked = AsyncResult.builder(statusResult)

    .onInitial((): ChatComposerState | undefined => undefined)
    .onErrorTag("DocumentNotFoundError", () => ({
      kind: "unavailable" as const,
      message: composerMessages.documentNotFound,
      showEmbedLink: true,
    }))
    .onErrorTag("DocumentDbError", () => ({
      kind: "unavailable" as const,
      message: composerMessages.failed,
    }))

    .onFailure(() => ({
      kind: "unavailable" as const,
      message: composerMessages.network,
    }))
    .onSuccess((status) => blockedByStatus(status.status))
    .exhaustive();

  const inFlight =
    liveAnswerKind === "thinking" || liveAnswerKind === "streaming";

  const askQuestion = (text: string) => {
    const trimmed = text.trim();

    if (trimmed === "") {
      setComposerError(composerMessages.empty);
      return;
    }
    if (trimmed.length > MAX_QUESTION_LENGTH) {
      setComposerError(composerMessages.tooLong);
      return;
    }

    setComposerError(undefined);
    setQuestion("");

    startNextAnswer({ conversationId, docId, question: trimmed });
    setTurns((current) => [
      ...withoutUnanswered(current),
      { id: nextTurnId, question: trimmed },
    ]);
    setNextTurnId(crypto.randomUUID());
  };

  const stopAnswering = () => {
    if (liveTurn === undefined) {
      return;
    }
    stopLiveAnswer(Atom.Interrupt);
  };

  return (
    <SidebarProvider>
      <ChatSidebar
        docId={docId}
        activeConversationId={conversationId}
      />
      <SidebarInset className="h-svh overflow-hidden text-foreground">
        <header className="flex shrink-0 items-center gap-2 px-4 py-4 sm:px-6">
          <SidebarTrigger className="md:hidden" label="Open menu">
            <MenuIcon />
          </SidebarTrigger>
          <Link
            to="/embed"
            className={cn(
              buttonVariants({ variant: "link", size: "sm" }),
              "gap-1.5 px-0 text-muted-foreground transition-colors hover:text-foreground hover:no-underline",
            )}
          >
            <FileUpIcon />
            Add PDF
          </Link>
        </header>

        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col overflow-hidden">
        <MessageScrollerProvider autoScroll scrollPreviousItemPeek={64}>
          <MessageScroller className="flex-1">
            <MessageScrollerViewport>
              <MessageScrollerContent
                aria-busy={inFlight || historyState.kind === "loading"}
                className="px-6 py-6"
              >
                {historyState.kind === "loading" ? (
                  <MessageScrollerItem messageId="conversation-history-loading">
                    <p
                      className="text-sm text-muted-foreground"
                      role="status"
                    >
                      Loading conversation…
                    </p>
                  </MessageScrollerItem>
                ) : null}

                {historyState.kind === "error" ? (
                  <MessageScrollerItem messageId="conversation-history-error">
                    <p className="text-sm text-destructive" role="alert">
                      The previous conversation could not be loaded.
                    </p>
                  </MessageScrollerItem>
                ) : null}

                {historyState.kind === "ready"
                  ? historyState.turns.map((turn) => (
                      <MessageScrollerItem
                        key={turn.id}
                        messageId={turn.id}
                        scrollAnchor
                      >
                        <ChatTurn
                          question={turn.question}
                          answer={turn.answer}
                        />
                      </MessageScrollerItem>
                    ))
                  : null}

                {visibleTurns.map((turn) => (
                  <MessageScrollerItem
                    key={turn.id}
                    messageId={turn.id}
                    scrollAnchor
                  >
                    <LiveChatTurn turn={turn} />
                  </MessageScrollerItem>
                ))}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>

        <div className="shrink-0 px-6 pb-6">
          <ChatComposer
            placeholder={
              fileName === undefined ? undefined : `Ask about ${fileName}`
            }
            state={composerState({
              blocked,
              historyLoading: historyState.kind === "loading",
              lastAnswerKind: liveAnswerKind,
              question: composerQuestion,
              composerError: composerMessage,
            })}
            handlers={{
              onSubmit: (message) => askQuestion(message.text),
              onStop: stopAnswering,
              onChange: (next) => {
                setTurns(withoutUnanswered);
                setQuestion(next);
                if (composerError !== undefined) {
                  setComposerError(undefined);
                }
              },
            }}
          />
        </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

function LiveChatTurn({ turn }: { readonly turn: Turn }) {
  const result = useAtomValue(answerAtom(turn.id));

  return <ChatTurn question={turn.question} answer={answerState(result)} />;
}

function savedTurns(
  messages: ReadonlyArray<ConversationHistoryMessage>,
): ReadonlyArray<SavedTurn> {
  const turns: Array<SavedTurn> = [];

  for (let index = 0; index < messages.length; index += 1) {
    const question = messages[index];

    if (question === undefined || question.role !== "user") {
      continue;
    }

    const possibleAnswer = messages[index + 1];

    if (possibleAnswer?.role === "assistant") {
      turns.push({
        id: question.id,
        question: question.content,
        answer: {
          kind: "complete",
          text: possibleAnswer.content,
          pages: possibleAnswer.sourcePages,
        },
      });
      index += 1;
      continue;
    }

    turns.push({
      id: question.id,
      question: question.content,
      answer: {
        kind: "error",
        message: "This answer was not completed.",
      },
    });
  }

  return turns;
}

const blockedByStatus = Match.type<DocumentStatus["status"]>().pipe(
  Match.when("ready", () => undefined),
  Match.when("failed", () => ({
    kind: "unavailable" as const,
    message: composerMessages.indexingFailed,
    showEmbedLink: true,
  })),
  Match.whenOr("pending", "processing", () => ({
    kind: "unavailable" as const,
    message: composerMessages.stillIndexing,
  })),
  Match.exhaustive,
);

function composerState({
  blocked,
  historyLoading,
  lastAnswerKind,
  question,
  composerError,
}: {
  readonly blocked: ChatComposerState | undefined;
  readonly historyLoading: boolean;
  readonly lastAnswerKind: AnswerState["kind"] | undefined;
  readonly question: string;
  readonly composerError: string | undefined;
}): ChatComposerState {
  if (blocked !== undefined) {
    return blocked;
  }
  if (historyLoading) {
    return { kind: "loading" };
  }
  if (lastAnswerKind === "thinking") {
    return { kind: "sending", question };
  }
  if (lastAnswerKind === "streaming") {
    return { kind: "streaming" };
  }
  if (composerError !== undefined) {
    return { kind: "error", question, message: composerError };
  }
  if (question !== "") {
    return { kind: "typing", question };
  }
  return { kind: "idle" };
}
