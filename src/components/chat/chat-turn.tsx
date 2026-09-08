import { Match } from "effect";

import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Marker, MarkerContent } from "@/components/ui/marker";
import {
  Message,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message";

export type AnswerState =
  | { readonly kind: "thinking" }
  | { readonly kind: "streaming"; readonly text: string }
  | {
      readonly kind: "complete";
      readonly text: string;
      readonly pages: ReadonlyArray<number>;
    }
  | { readonly kind: "stopped"; readonly text: string }
  | {
      readonly kind: "error";
      readonly message: string;
      readonly text?: string;
    };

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
            <BubbleContent className="text-base">{question}</BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>

      <Message>
        <MessageContent>{renderAnswer(answer)}</MessageContent>
      </Message>
    </div>
  );
}

const renderAnswer = Match.type<AnswerState>().pipe(
  Match.discriminatorsExhaustive("kind")({
    thinking: () => (
      <Marker role="status">
        <MarkerContent className="text-base shimmer shimmer-color-foreground">
          Searching…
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
      <BubbleContent className="text-base whitespace-pre-wrap">
        {text}
        {streaming ? <Caret /> : null}
      </BubbleContent>
    </Bubble>
  );
}

function AnswerPages({ pages }: { readonly pages: ReadonlyArray<number> }) {
  if (pages.length === 0) {
    return null;
  }

  return (
    <MessageFooter className="text-sm">
      Based on {pages.length === 1 ? "page" : "pages"} {pages.join(", ")}
    </MessageFooter>
  );
}

function Caret() {
  return (
    <span
      aria-hidden
      className="ml-0.5 inline-block h-4.5 w-[2px] translate-y-0.5 animate-pulse bg-foreground"
    />
  );
}
