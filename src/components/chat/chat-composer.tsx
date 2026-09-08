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

export const composerMessages = {
  empty: "Type a question first.",
  tooLong: "That question is too long. Keep it under 1,000 characters.",
  network: "Could not reach the server. Check your connection and try again.",
  failed: "We could not answer that. Please try again.",
  rateLimited: "Too many questions at once. Wait a few seconds and try again.",

  documentNotFound: "We could not find this document.",
  stillIndexing: "This document is still being indexed.",
  indexingFailed: "This document could not be indexed.",
} as const;

export type ChatComposerState =
  | { readonly kind: "idle" }
  | { readonly kind: "loading" }
  | { readonly kind: "typing"; readonly question: string }
  | { readonly kind: "sending"; readonly question: string }
  | { readonly kind: "streaming" }
  | {
      readonly kind: "error";
      readonly question: string;
      readonly message: string;
    }
  | {
      readonly kind: "unavailable";
      readonly message: string;
      readonly showEmbedLink?: boolean;
    };

export type ChatComposerHandlers = {
  readonly onSubmit?: (message: PromptInputMessage) => void;
  readonly onStop?: () => void;
  readonly onChange?: (question: string) => void;
};

export function ChatComposer({
  state,
  handlers = {},
  placeholder,
}: {
  readonly state: ChatComposerState;
  readonly handlers?: ChatComposerHandlers;
  readonly placeholder?: string;
}) {
  const status = statusFor(state);
  const inFlight =
    state.kind === "loading" ||
    state.kind === "sending" ||
    state.kind === "streaming";
  const disabled = inFlight || state.kind === "unavailable";

  const question =
    state.kind === "typing" ||
    state.kind === "sending" ||
    state.kind === "error"
      ? state.question
      : "";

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
            disabled={
              state.kind === "loading" ||
              state.kind === "sending" ||
              state.kind === "unavailable"
            }
            status={status}
          />
        </PromptInputFooter>
      </PromptInput>

      {message === undefined ? null : (
        <p
          className="flex items-start gap-1.5 px-1 text-xs text-destructive"
          role="alert"
        >
          <CircleAlertIcon className="mt-px size-3.5 shrink-0" />
          <span>
            {message}
            {state.kind === "unavailable" && state.showEmbedLink ? (
              <>
                {" "}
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

const statusFor: (state: ChatComposerState) => PromptInputStatus = Match.type<
  ChatComposerState
>().pipe(
  Match.discriminatorsExhaustive("kind")({
    idle: () => "ready" as const,
    loading: () => "submitted" as const,
    typing: () => "ready" as const,
    sending: () => "submitted" as const,
    streaming: () => "streaming" as const,
    error: () => "error" as const,
    unavailable: () => "ready" as const,
  }),
);
