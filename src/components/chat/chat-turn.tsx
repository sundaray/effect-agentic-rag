import { Match } from "effect";
import { Loader2Icon } from "lucide-react";

import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import { Message, MessageContent } from "@/components/ui/message";

/* -------------------------------------------------------------------- state */

export type AnswerState =
  /** Sent, retrieving, no token yet. */
  | { readonly kind: "thinking" }
  /** Tokens arriving. `text` is what has landed so far. */
  | { readonly kind: "streaming"; readonly text: string }
  /** Finished. */
  | { readonly kind: "complete"; readonly text: string }
  /** Stopped partway. The partial text stays; it was still real output. */
  | { readonly kind: "stopped"; readonly text: string }
  /**
   * The request or the stream failed. `text` is set only when the answer had
   * already started, and it stays on screen for the same reason a stopped one
   * does: the reader saw it, so removing it would misreport what happened.
   */
  | {
      readonly kind: "error";
      readonly message: string;
      readonly text?: string;
    };

/* ---------------------------------------------------------------- rendering */

/**
 * One exchange: the question, then the answer. Presentational, like
 * ChatComposer and UploadPanel, so the states gallery can render every variant
 * with nothing behind it.
 *
 * The question gets a filled bubble and the answer gets `ghost`, which drops
 * the bubble background entirely. A grounded answer is often several
 * paragraphs, and a long block of text inside a coloured bubble reads worse
 * than plain text on the page.
 */
export function ChatTurn({
  question,
  answer,
}: {
  readonly question: string;
  readonly answer: AnswerState;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Message align="end">
        <MessageContent>
          <Bubble align="end">
            <BubbleContent>{question}</BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>

      <Message>
        <MessageContent>{renderAnswer(answer)}</MessageContent>
      </Message>
    </div>
  );
}

/**
 * Every shape an answer can take, matched on its `kind`.
 *
 * `discriminatorsExhaustive` rather than a chain of `if`s: a new answer state
 * cannot be added without a branch for it here, which is the failure mode a
 * fall-through `return` would hide.
 *
 * Note what none of these render: no footer under a finished answer, so no
 * citations, no copy, no ask-again. A stopped answer is signalled by the
 * partial text plus the submit button going back to an arrow, not by a line of
 * copy.
 */
const renderAnswer = Match.type<AnswerState>().pipe(
  Match.discriminatorsExhaustive("kind")({
    // role="status" so assistive tech announces the wait without the caller
    // having to manage a live region.
    thinking: () => (
      <Marker role="status">
        <MarkerIcon>
          <Loader2Icon className="animate-spin" />
        </MarkerIcon>
        <MarkerContent>Searching the document</MarkerContent>
      </Marker>
    ),
    error: (answer) => (
      <div className="flex flex-col gap-2">
        {answer.text === undefined ? null : <AnswerText text={answer.text} />}
        <Bubble variant="destructive">
          <BubbleContent role="alert">{answer.message}</BubbleContent>
        </Bubble>
      </div>
    ),
    streaming: (answer) => <AnswerText text={answer.text} streaming />,
    complete: (answer) => <AnswerText text={answer.text} />,
    stopped: (answer) => <AnswerText text={answer.text} />,
  }),
);

function AnswerText({
  text,
  streaming = false,
}: {
  readonly text: string;
  readonly streaming?: boolean;
}) {
  return (
    <Bubble variant="ghost">
      <BubbleContent className="whitespace-pre-wrap">
        {text}
        {streaming ? <Caret /> : null}
      </BubbleContent>
    </Bubble>
  );
}

function Caret() {
  return (
    <span
      aria-hidden
      className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-foreground"
    />
  );
}
