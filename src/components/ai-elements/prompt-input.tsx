import {
  Children,
  type ComponentProps,
  type FormEvent,
  type FormEventHandler,
  type HTMLAttributes,
  type KeyboardEventHandler,
  useState,
} from "react";
import { ArrowUpIcon, Loader2Icon, SquareIcon } from "lucide-react";

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { cn } from "@/lib/utils";

/**
 * Adapted from AI Elements `prompt-input` (registry.ai-sdk.dev), cut down from
 * 1399 lines to the parts this app uses.
 *
 * Removed, and why:
 * - Attachments, paste-to-attach, and drag-and-drop. The PDF is uploaded and
 *   embedded on `/` before this page loads, so a file picker here would offer
 *   something the chat flow cannot do.
 * - Model picker, web search toggle, and speech input. One model, one key,
 *   no search tools.
 * - Action menu, tabs, command palette, hover cards, and the lifted-state
 *   provider. Nothing in the chat flow needs them.
 * - The `ai` package types. `ChatStatus` is replaced by `PromptInputStatus`
 *   below, because status here comes from an Effect Atom AsyncResult, not from
 *   the AI SDK.
 *
 * Kept: the auto-resizing textarea, Enter to send with Shift+Enter for a new
 * line, IME composition handling, form reset on submit, and the status-driven
 * submit icon.
 */

/** Local stand-in for the AI SDK's `ChatStatus`. */
export type PromptInputStatus = "ready" | "submitted" | "streaming" | "error";

export type PromptInputMessage = {
  text: string;
};

export type PromptInputProps = Omit<
  HTMLAttributes<HTMLFormElement>,
  "onSubmit"
> & {
  onSubmit: (
    message: PromptInputMessage,
    event: FormEvent<HTMLFormElement>,
  ) => void;
};

export const PromptInput = ({
  className,
  onSubmit,
  children,
  ...props
}: PromptInputProps) => {
  const handleSubmit: FormEventHandler<HTMLFormElement> = (event) => {
    event.preventDefault();

    const form = event.currentTarget;
    const formData = new FormData(form);
    const text = (formData.get("message") as string) || "";

    // Reset before handing off, so a slow submit cannot lose keystrokes typed
    // while it runs. A caller that wants to keep the text on failure puts it
    // back through the textarea's controlled value.
    form.reset();

    onSubmit({ text }, event);
  };

  return (
    <form
      className={cn("w-full", className)}
      onSubmit={handleSubmit}
      {...props}
    >
      <InputGroup className="overflow-hidden">{children}</InputGroup>
    </form>
  );
};

export type PromptInputBodyProps = HTMLAttributes<HTMLDivElement>;

export const PromptInputBody = ({
  className,
  ...props
}: PromptInputBodyProps) => (
  <div className={cn("contents", className)} {...props} />
);

export type PromptInputTextareaProps = ComponentProps<typeof InputGroupTextarea>;

export const PromptInputTextarea = ({
  className,
  // Names nothing on purpose. The caller passes "Ask about <file>.pdf" once
  // the document's name is known; until then "this PDF" would point at
  // something the page never shows.
  placeholder = "Ask your question",
  ...props
}: PromptInputTextareaProps) => {
  const [isComposing, setIsComposing] = useState(false);

  const handleKeyDown: KeyboardEventHandler<HTMLTextAreaElement> = (event) => {
    if (event.key !== "Enter") {
      return;
    }
    // Mid-composition Enter commits the candidate text in an IME. It is not a
    // send.
    if (isComposing || event.nativeEvent.isComposing) {
      return;
    }
    if (event.shiftKey) {
      return;
    }

    event.preventDefault();

    const form = event.currentTarget.form;
    const submitButton = form?.querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement | null;
    if (submitButton?.disabled) {
      return;
    }

    form?.requestSubmit();
  };

  return (
    <InputGroupTextarea
      className={cn("field-sizing-content max-h-48 min-h-16", className)}
      name="message"
      onCompositionEnd={() => setIsComposing(false)}
      onCompositionStart={() => setIsComposing(true)}
      onKeyDown={handleKeyDown}
      placeholder={placeholder}
      {...props}
    />
  );
};

export type PromptInputFooterProps = Omit<
  ComponentProps<typeof InputGroupAddon>,
  "align"
>;

export const PromptInputFooter = ({
  className,
  ...props
}: PromptInputFooterProps) => (
  <InputGroupAddon
    align="block-end"
    className={cn("justify-between gap-1", className)}
    {...props}
  />
);

export type PromptInputToolsProps = HTMLAttributes<HTMLDivElement>;

export const PromptInputTools = ({
  className,
  ...props
}: PromptInputToolsProps) => (
  <div className={cn("flex items-center gap-1", className)} {...props} />
);

export type PromptInputButtonProps = ComponentProps<typeof InputGroupButton>;

export const PromptInputButton = ({
  variant = "ghost",
  className,
  size,
  ...props
}: PromptInputButtonProps) => {
  const resolvedSize =
    size ?? (Children.count(props.children) > 1 ? "sm" : "icon-sm");

  return (
    <InputGroupButton
      className={cn(className)}
      size={resolvedSize}
      type="button"
      variant={variant}
      {...props}
    />
  );
};

export type PromptInputSubmitProps = ComponentProps<typeof InputGroupButton> & {
  status?: PromptInputStatus;
};

export const PromptInputSubmit = ({
  className,
  variant = "default",
  size = "icon-sm",
  status,
  children,
  ...props
}: PromptInputSubmitProps) => {
  // An arrow reads as "send" to most people. The corner-return glyph upstream
  // uses is really a keyboard hint. The error state keeps the arrow too,
  // because the button's job after a failure is still to send: the message
  // under the composer is what reports the failure.
  let icon = <ArrowUpIcon className="size-4" />;
  let label = "Send question";

  if (status === "submitted") {
    icon = <Loader2Icon className="size-4 animate-spin" />;
    label = "Sending";
  } else if (status === "streaming") {
    // Filled square inside the same circle, so stop reads as the same control
    // rather than a new one appearing.
    icon = <SquareIcon className="size-3.5 fill-current" />;
    label = "Stop answering";
  }

  return (
    <InputGroupButton
      aria-label={label}
      className={cn("rounded-full", className)}
      size={size}
      type="submit"
      variant={variant}
      {...props}
    >
      {children ?? icon}
    </InputGroupButton>
  );
};
