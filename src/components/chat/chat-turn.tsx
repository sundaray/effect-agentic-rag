import { Match } from "effect";

import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Marker, MarkerContent } from "@/components/ui/marker";
import {
  Message,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message";

/* -------------------------------------------------------------------- state */

export type AnswerState =
  /** Sent, retrieving, no token yet. */
  | { readonly kind: "thinking" }
  /** Tokens arriving. `text` is what has landed so far. */
  | { readonly kind: "streaming"; readonly text: string }
  /**
   * Finished. `pages` is what retrieval drew on, and it arrives at the end of
   * the stream, so this is the only state that can carry it.
   */
  | {
      readonly kind: "complete";
      readonly text: string;
      readonly pages: ReadonlyArray<number>;
    }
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
 * ChatComposer and EmbedCard, so the states gallery can render every variant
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
 * A finished answer gets a footer naming the pages behind it. That is all it
 * gets: no copy, no ask-again. A stopped answer is signalled by the partial
 * text plus the submit button going back to an arrow, not by a line of copy.
 */
const renderAnswer = Match.type<AnswerState>().pipe(
  Match.discriminatorsExhaustive("kind")({
    // role="status" so assistive tech announces the wait without the caller
    // having to manage a live region.
    //
    // The shimmer is the whole signal, so there is no spinner beside it. Both
    // say the same thing, that we are waiting and cannot say for how long, and
    // two of them moving in one line of text only compete. It is the signal
    // the upload panel already uses on a file name while it is being worked
    // on, which is the same idea as this.
    //
    // `shimmer-color-foreground` rather than raising the text to
    // `text-foreground`: the highlight defaults to currentColor at a fifth of
    // its alpha, which on this muted line would make the word fade out as the
    // band crossed it instead of lighting up. Naming the colour sweeps a
    // bright band through muted text, so the status stays quieter than the
    // answer it precedes.
    //
    // Just "Searching". The composer under it already names the file, and the
    // shorter word suits both the second it is on screen and the sweep, which
    // reads as a pulse across one word and a slow wipe across a sentence.
    thinking: () => (
      <Marker role="status">
        <MarkerContent className="shimmer shimmer-color-foreground">
          Searching
        </MarkerContent>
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
    complete: (answer) => (
      <>
        <AnswerText text={answer.text} />
        <AnswerPages pages={answer.pages} />
      </>
    ),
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

/**
 * The pages the answer was built from.
 *
 * These come from the retrieval step rather than from the model, so unlike a
 * page number written into the answer they cannot be invented. They are the
 * pages searched, though, not the pages quoted: a question answered entirely
 * from page 2 still lists every page the four retrieved chunks came from.
 * "Based on" rather than a bare page number, because that is the claim the
 * list can actually support.
 *
 * Nothing renders when retrieval found nothing, which is the same turn that
 * carries the "not in this document" answer.
 */
function AnswerPages({ pages }: { readonly pages: ReadonlyArray<number> }) {
  if (pages.length === 0) {
    return null;
  }

  return (
    <MessageFooter>
      Based on {pages.length === 1 ? "page" : "pages"} {pages.join(", ")}
    </MessageFooter>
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
