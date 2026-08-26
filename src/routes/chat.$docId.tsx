import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Match } from "effect";
import { Atom, AsyncResult } from "effect/unstable/reactivity";
import { ArrowLeftIcon } from "lucide-react";
import { useState } from "react";

import { answerAtom } from "@/atoms/chat";
import { documentStatusAtom } from "@/atoms/document";
import { answerState } from "@/components/chat/answer-state";
import {
  ChatComposer,
  composerMessages,
  type ChatComposerState,
} from "@/components/chat/chat-composer";
import { ChatTurn, type AnswerState } from "@/components/chat/chat-turn";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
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
  component: ChatPage,
});

/** Long enough for any real question, short enough to bound the request body. */
const MAX_QUESTION_LENGTH = 1000;

/**
 * The key for the turn that does not exist yet, so that the hooks below always
 * have an atom to hold on to. It stays `Initial` forever and the page ignores
 * it while there is no live turn.
 */
const NO_TURN = "";

/** A question on screen. The answer lives in that turn's atom, not here. */
type Turn = {
  readonly id: string;
  readonly question: string;
};

function ChatPage() {
  const { docId } = Route.useParams();
  const [conversationId] = useState(() => {
    const key = `conversation:${docId}`;

    if (typeof window === "undefined") {
      return crypto.randomUUID();
    }

    const existing = window.localStorage.getItem(key);
    if (existing !== null) return existing;

    const created = crypto.randomUUID();
    window.localStorage.setItem(key, created);
    return created;
  });
  const statusResult = useAtomValue(documentStatusAtom(docId));

  const [turns, setTurns] = useState<ReadonlyArray<Turn>>([]);
  const [question, setQuestion] = useState("");
  const [composerError, setComposerError] = useState<string>();

  // The id the next question will use, generated before it is asked. That is
  // what lets `useAtomSet` mount the atom now and write to it later: a turn is
  // never started on an atom nothing is holding.
  const [nextTurnId, setNextTurnId] = useState(() => crypto.randomUUID());
  const startNextAnswer = useAtomSet(answerAtom(nextTurnId));

  // The turn being answered is always the last one. The page watches it for
  // the composer, while each turn on screen reads its own atom.
  const liveTurn = turns.at(-1);
  const liveAtom = answerAtom(liveTurn?.id ?? NO_TURN);
  const liveResult = useAtomValue(liveAtom);
  const stopLiveAnswer = useAtomSet(liveAtom);

  const liveAnswer =
    liveTurn === undefined ? undefined : answerState(liveResult);
  const liveAnswerKind = liveAnswer?.kind;

  /**
   * A question that produced nothing: it failed before a single token arrived,
   * so the reader learned nothing from it. A failure that arrived mid-answer
   * has text, and that one belongs in the thread.
   *
   * The page shows this one in the box instead of in the thread, so retrying
   * is one press. Nothing is deleted at this point: what the reader sees is
   * worked out below, and the turn leaves `turns` for real when they do
   * something about it.
   */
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

  /**
   * Drops the taken-back turn for real. Called from the two things the reader
   * can do next, editing the question or sending one, because those are the
   * moments the thread actually changes. Returns `current` untouched
   * otherwise, so React skips the re-render on every keystroke.
   */
  const withoutUnanswered = (current: ReadonlyArray<Turn>) =>
    unanswered === undefined
      ? current
      : current.filter((turn) => turn.id !== unanswered.turn.id);

  // The file name is the only place the page names the document being
  // queried, so it goes in the placeholder rather than a line of its own.
  const fileName = AsyncResult.builder(statusResult)
    .onSuccess((status) => status.fileName)
    .orElse(() => undefined);

  // Why the document cannot answer, or undefined when it can. Matched on the
  // error tag rather than collapsed into "not ready", because the reader's
  // next move is different in each case: start over, wait, or retry.
  const blocked = AsyncResult.builder(statusResult)
    // Still checking. Let them type; the status usually lands first.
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
    // No decoded wire error means nothing answered at all.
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

    // Start the answer, put the question on screen, then move the spare id on
    // for the question after this one. Writing first is what makes the turn
    // arrive already running rather than blank.
    startNextAnswer({ conversationId, docId, question: trimmed });
    setTurns((current) => [
      ...withoutUnanswered(current),
      { id: nextTurnId, question: trimmed },
    ]);
    setNextTurnId(crypto.randomUUID());
  };

  // A real cancel, not a relabelled one. Writing `Interrupt` kills the fiber
  // reading the stream, which drops the connection, which ends the work the
  // Worker was doing for it. The text that already arrived stays: the atom
  // carries the last value through to the failure.
  const stopAnswering = () => {
    if (liveTurn === undefined) {
      return;
    }
    stopLiveAnswer(Atom.Interrupt);
  };

  return (
    <main className="flex h-screen flex-col bg-background text-foreground">
      <header className="shrink-0 px-6 py-4">
        <Link
          to="/"
          // The link variant, minus two of its defaults: the primary colour,
          // which is the app's accent and too light to read as body text, and
          // the underline. The only thing that moves on hover is the arrow.
          className={cn(
            buttonVariants({ variant: "link", size: "sm" }),
            "group gap-1.5 px-0 text-muted-foreground transition-colors hover:text-foreground hover:no-underline",
          )}
        >
          <ArrowLeftIcon className="transition-transform group-hover:-translate-x-0.5" />
          Home
        </Link>
      </header>

      {/*
        No horizontal padding here. The scroller inside is the element that
        scrolls, so the scrollbar is drawn at its right edge: pad this and the
        bar lands flush against the right-aligned question bubbles. The padding
        goes on the scroller's content and on the composer instead, which puts
        that gap between the bubbles and the bar.
      */}
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col overflow-hidden">
        <MessageScrollerProvider autoScroll scrollPreviousItemPeek={64}>
          <MessageScroller className="flex-1">
            <MessageScrollerViewport>
              <MessageScrollerContent aria-busy={inFlight} className="px-6 py-6">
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
              lastAnswerKind: liveAnswerKind,
              question: composerQuestion,
              composerError: composerMessage,
            })}
            handlers={{
              onSubmit: (message) => askQuestion(message.text),
              onStop: stopAnswering,
              onChange: (next) => {
                // Editing is what turns the taken-back question into an
                // ordinary draft: the failed turn leaves the thread here.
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
    </main>
  );
}

/**
 * One turn, reading its own answer.
 *
 * The subscription lives here rather than in the page so that a token arriving
 * for the turn being answered re-renders that turn alone, instead of the whole
 * thread on every token.
 */
function LiveChatTurn({ turn }: { readonly turn: Turn }) {
  const result = useAtomValue(answerAtom(turn.id));

  return <ChatTurn question={turn.question} answer={answerState(result)} />;
}

/**
 * A document that exists but is not ready. Waiting is the action while it is
 * indexing, so that case gets no link away; a failed one cannot recover, so it
 * does.
 */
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

/**
 * One place that decides which state the composer is in, instead of the same
 * conditionals spread through the page.
 */
function composerState({
  blocked,
  lastAnswerKind,
  question,
  composerError,
}: {
  readonly blocked: ChatComposerState | undefined;
  readonly lastAnswerKind: AnswerState["kind"] | undefined;
  readonly question: string;
  readonly composerError: string | undefined;
}): ChatComposerState {
  if (blocked !== undefined) {
    return blocked;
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
