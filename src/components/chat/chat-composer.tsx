import { Link } from "@tanstack/react-router";
import { Match } from "effect";
import { CircleAlertIcon } from "lucide-react";

import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  type PromptInputMessage,
  type PromptInputStatus,
} from "@/components/ai-elements/prompt-input";

/* --------------------------------------------------------------------- copy */

/**
 * Every message the composer can show, in one place. Same convention as
 * `ingestFailedMessage` in document/errors.ts: the copy lives with the thing
 * that owns it, not scattered through render branches.
 */
export const composerMessages = {
  /** Send pressed with an empty box. Send is never disabled as a gate. */
  empty: "Type a question first.",
  tooLong: "That question is too long. Keep it under 1,000 characters.",
  /** Shared with the upload page, where the same failure means the same thing. */
  network: "Could not reach the server. Check your connection and try again.",
  /** One message for every server-side answer failure, as with ingest. */
  failed: "We could not answer that. Please try again.",
  rateLimited: "Too many questions at once. Wait a few seconds and try again.",

  /* The four ways a document can fail to answer. They are kept apart because
     the reader's next move differs: start over, wait, or retry. */

  /** 404. The document never existed, so "no longer available" would lie. */
  documentNotFound: "We could not find this document.",
  stillIndexing: "This document is still being indexed.",
  indexingFailed: "This document could not be indexed.",
} as const;

/* -------------------------------------------------------------------- state */

export type ChatComposerState =
  /** Empty box, ready. */
  | { readonly kind: "idle" }
  /** Text in the box, nothing in flight. */
  | { readonly kind: "typing"; readonly question: string }
  /** Question sent, no token has arrived yet. */
  | { readonly kind: "sending"; readonly question: string }
  /** Tokens arriving. The submit button is a stop control. */
  | { readonly kind: "streaming" }
  /** Something failed. The question stays in the box so retry is one press. */
  | {
      readonly kind: "error";
      readonly question: string;
      readonly message: string;
    }
  /** The composer cannot be used at all. */
  | {
      readonly kind: "unavailable";
      readonly message: string;
      /**
       * Whether starting over is the reader's next move. False while a
       * document is still indexing, where waiting is the action and a link
       * away would be the wrong advice.
       */
      readonly showEmbedLink?: boolean;
    };

export type ChatComposerHandlers = {
  readonly onSubmit?: (message: PromptInputMessage) => void;
  readonly onStop?: () => void;
  readonly onChange?: (question: string) => void;
};

/* ---------------------------------------------------------------- rendering */

/**
 * Presentational. Takes a state, renders it. Every handler is optional, which
 * is what lets the states gallery render all of these with no API behind them.
 * Mirrors the UploadPanel / UploadForm split on the homepage.
 */
export function ChatComposer({
  state,
  handlers = {},
  placeholder,
}: {
  readonly state: ChatComposerState;
  readonly handlers?: ChatComposerHandlers;
  /**
   * Names the document being queried, which is the only place the page says
   * which PDF this is. Falls back to the generic prompt while the file name is
   * still loading.
   */
  readonly placeholder?: string;
}) {
  const status = statusFor(state);
  const inFlight = state.kind === "sending" || state.kind === "streaming";
  const disabled = inFlight || state.kind === "unavailable";

  const question =
    state.kind === "typing" ||
    state.kind === "sending" ||
    state.kind === "error"
      ? state.question
      : "";

  // Every message the composer can show is now a failure, so there is no
  // neutral variant left to branch on.
  const message =
    state.kind === "error" || state.kind === "unavailable"
      ? state.message
      : undefined;

  return (
    <div className="flex w-full flex-col gap-2">
      <PromptInput
        onSubmit={(submitted, event) => {
          if (state.kind === "streaming") {
            event.preventDefault();
            handlers.onStop?.();
            return;
          }
          handlers.onSubmit?.(submitted);
        }}
      >
        <PromptInputBody>
          <PromptInputTextarea
            aria-invalid={message !== undefined || undefined}
            disabled={disabled}
            onChange={(event) => handlers.onChange?.(event.currentTarget.value)}
            placeholder={placeholder}
            value={question}
          />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputTools />
          <PromptInputSubmit
            disabled={state.kind === "sending" || state.kind === "unavailable"}
            status={status}
          />
        </PromptInputFooter>
      </PromptInput>

      {/* Nothing under the composer unless something went wrong. */}
      {message === undefined ? null : (
        <p
          className="flex items-start gap-1.5 px-1 text-xs text-destructive"
          role="alert"
        >
          {/* An icon as well as the colour, so a failure is never signalled by
              colour alone. */}
          <CircleAlertIcon className="mt-px size-3.5 shrink-0" />
          <span>
            {message}
            {state.kind === "unavailable" && state.showEmbedLink ? (
              <>
                {" "}
                {/* Named for the page it lands on, so the label and the
                    heading there read as the same thing. */}
                <Link
                  to="/"
                  className="font-semibold text-blue-700 underline underline-offset-2 hover:no-underline dark:text-blue-400"
                >
                  Embed PDF
                </Link>
              </>
            ) : null}
          </span>
        </p>
      )}
    </div>
  );
}

/**
 * The composer state mapped onto the four statuses the submit button knows.
 *
 * `discriminatorsExhaustive` rather than a switch: adding a state to
 * ChatComposerState becomes a type error here, instead of falling quietly into
 * a `default` branch and rendering as ready.
 */
const statusFor: (state: ChatComposerState) => PromptInputStatus = Match.type<
  ChatComposerState
>().pipe(
  Match.discriminatorsExhaustive("kind")({
    idle: () => "ready" as const,
    typing: () => "ready" as const,
    sending: () => "submitted" as const,
    streaming: () => "streaming" as const,
    error: () => "error" as const,
    unavailable: () => "ready" as const,
  }),
);
