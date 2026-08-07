import type { FormEventHandler } from "react";
import {
  Button as AriaButton,
  DropZone as AriaDropZone,
  FileTrigger,
  Text,
} from "react-aria-components";
import {
  CircleAlert,
  CircleCheck,
  FileText,
  LoaderCircle,
  X,
} from "lucide-react";

import pdfFileIcon from "@/assets/pdf-file-icon.svg";
import {
  Attachment,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Presentational only. Every state of the home page is a value of
 * `EmbedCardState`, so each one can be rendered and reviewed on its own.
 *
 * The root element is the `<form>` itself rather than a div inside one. The
 * Embed button is a submit button, and a submit button with no form above it
 * does nothing at all, silently. Making the card the form is what stops any
 * caller from rendering the button outside one.
 */

export type FileSummary = {
  readonly fileName: string;
  readonly sizeLabel: string;
};

export type EmbedCardState =
  /** First load. Nothing selected. */
  | { readonly kind: "idle" }
  /** A PDF is being dragged over the zone. */
  | { readonly kind: "dragOver" }
  /**
   * Something went wrong and the file it went wrong with is gone: rejected
   * before it was opened, unreadable, or a job that failed. There is no card
   * for it, because none of those leave a file worth keeping on screen.
   */
  | { readonly kind: "error"; readonly message: string }
  /** pdf.js is walking the pages in the browser. */
  | {
      readonly kind: "parsing";
      readonly file: FileSummary;
      readonly pagesDone: number;
      readonly pagesTotal: number;
    }
  /** Text extracted. Embed is now live. */
  | {
      readonly kind: "parsed";
      readonly file: FileSummary;
      readonly pageCount: number;
    }
  /**
   * POST /api/documents is in flight. Text, not the file: pdf.js runs in the
   * browser and the PDF itself never leaves it.
   */
  | { readonly kind: "uploading"; readonly file: FileSummary }
  /**
   * The request failed. The file is untouched by that, and the pages are still
   * in memory, so this one keeps its card and Embed sends the same body again.
   */
  | {
      readonly kind: "serverError";
      readonly file: FileSummary;
      readonly pageCount: number;
      readonly message: string;
    }
  /**
   * A docId exists and the status is being polled. `failed` is not a status
   * here: a run that fails clears itself back to `error`, so this card only
   * ever describes a job that is still going or one that worked.
   */
  | {
      readonly kind: "job";
      readonly file: FileSummary;
      readonly status: "pending" | "processing" | "ready";
      readonly detail: string;
      /** A poll that could not be answered. The job itself may still be fine. */
      readonly alert?: string;
    };

/**
 * Every handler is optional so the states gallery can render the card with no
 * behaviour attached.
 */
export type EmbedCardHandlers = {
  readonly onSubmit?: FormEventHandler<HTMLFormElement>;
  readonly onSelectFiles?: (files: ReadonlyArray<File>) => void;
  readonly onCancel?: () => void;
  readonly onRemove?: () => void;
  readonly onOpenChat?: () => void;
};

export function EmbedCard({
  state,
  handlers = {},
}: {
  state: EmbedCardState;
  handlers?: EmbedCardHandlers;
}) {
  // Locked while work is running, live again once it is over. A finished job
  // is still a job, so leaving it in here left the zone greyed out after a
  // document was ready and made a second one need a page reload.
  //
  // Nothing else is needed to support that: picking a file resets the card
  // first, which clears the docId and hands the finished document down to the
  // list below.
  const isBusy =
    state.kind === "parsing" ||
    state.kind === "uploading" ||
    (state.kind === "job" && state.status !== "ready");

  return (
    <form
      noValidate
      // Without a handler this still has to swallow the submit, or the gallery
      // navigates away the first time someone presses Embed.
      onSubmit={handlers.onSubmit ?? ((event) => event.preventDefault())}
      className="flex w-full max-w-md flex-col gap-3 rounded-xl border border-border bg-card p-4"
    >
      <DropArea state={state} isDisabled={isBusy} handlers={handlers} />
      <ErrorBanner state={state} />
      <FileRow state={state} handlers={handlers} />
      <FooterActions state={state} handlers={handlers} />
    </form>
  );
}

/* ---------------------------------------------------------------- drop area */

function DropArea({
  state,
  isDisabled,
  handlers,
}: {
  state: EmbedCardState;
  isDisabled: boolean;
  handlers: EmbedCardHandlers;
}) {
  const forceDropTarget = state.kind === "dragOver";

  return (
    <AriaDropZone
      isDisabled={isDisabled}
      getDropOperation={(types) => (types.has("application/pdf") ? "copy" : "cancel")}
      onDrop={async (event) => {
        if (!handlers.onSelectFiles) return;
        // DropZone has no cap of its own, so the count check is ours. Every
        // dropped file is collected, not just the first, so dropping several
        // reports the real problem instead of silently taking one.
        const dropped = await Promise.all(
          event.items
            .filter((item) => item.kind === "file")
            .map((item) => item.getFile()),
        );
        handlers.onSelectFiles(dropped);
      }}
      className={({ isDropTarget, isFocusVisible }) =>
        cn(
          "relative flex min-h-56 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border bg-background px-6 pt-6 pb-12 text-center transition-colors",
          (isDropTarget || forceDropTarget) &&
            "border-solid border-primary bg-primary/10",
          isFocusVisible && "outline-2 outline-offset-2 outline-ring",
          // Not tinted red on an error. The banner says what went wrong, and
          // this zone is the way out of it rather than the thing at fault.
          isDisabled && "pointer-events-none opacity-60",
        )
      }
    >
      <img src={pdfFileIcon} alt="" aria-hidden className="h-14 w-auto" />
      <Text slot="label" className="text-sm font-medium">
        {forceDropTarget ? (
          "Drop to add"
        ) : (
          <>
            Drag and drop PDF <span className="text-muted-foreground">or</span>
          </>
        )}
      </Text>
      {!forceDropTarget && (
        <FileTrigger
          acceptedFileTypes={["application/pdf"]}
          onSelect={(files) =>
            handlers.onSelectFiles?.(files ? Array.from(files) : [])
          }
        >
          <AriaButton
            isDisabled={isDisabled}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Select PDF
          </AriaButton>
        </FileTrigger>
      )}
      <p className="absolute inset-x-0 bottom-3 text-xs text-muted-foreground">
        PDF only <span className="px-1 opacity-50">|</span> Max file size: 50MB
      </p>
    </AriaDropZone>
  );
}

/* -------------------------------------------------------------- error banner */

/**
 * One slot for every message, directly under the zone the message is about.
 * Errors used to be split between a line here and a banner further down, which
 * was two treatments for one idea.
 */
function ErrorBanner({ state }: { state: EmbedCardState }) {
  const message =
    state.kind === "error" || state.kind === "serverError"
      ? state.message
      : state.kind === "job"
        ? state.alert
        : undefined;

  if (!message) return null;

  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive"
    >
      <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>{message}</span>
    </div>
  );
}

/* ---------------------------------------------------------------- file card */

function FileRow({
  state,
  handlers,
}: {
  state: EmbedCardState;
  handlers: EmbedCardHandlers;
}) {
  if (
    state.kind === "idle" ||
    state.kind === "dragOver" ||
    state.kind === "error"
  ) {
    return null;
  }

  // While the request is in flight the card is inert. The only progress signal
  // is the spinner on the Embed button.
  const isInert = state.kind === "uploading";

  return (
    <div className="flex flex-col gap-2">
      <Attachment
        state={attachmentStateFor(state)}
        className={cn("w-full", isInert && "pointer-events-none")}
        aria-disabled={isInert || undefined}
      >
        <AttachmentMedia>
          <FileText aria-hidden />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>{state.file.fileName}</AttachmentTitle>
          <AttachmentDescription>
            <FileMeta state={state} />
          </AttachmentDescription>
        </AttachmentContent>
        <AttachmentActions>
          <FileAction state={state} handlers={handlers} />
        </AttachmentActions>
      </Attachment>

      {state.kind === "parsing" && (
        <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{
              width: `${Math.round((state.pagesDone / state.pagesTotal) * 100)}%`,
            }}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Maps a card state onto the Attachment component's own state prop.
 *
 * A server error is deliberately not `error` here. Nothing is wrong with the
 * file, only with the attempt to send it, and a red card would say the opposite.
 * The banner above carries that message on its own.
 */
function attachmentStateFor(
  state: EmbedCardState,
): "idle" | "uploading" | "processing" | "error" | "done" {
  switch (state.kind) {
    case "parsing":
      return "processing";
    case "uploading":
      return "uploading";
    case "job":
      return state.status === "ready" ? "done" : "processing";
    default:
      return "done";
  }
}

function FileMeta({ state }: { state: EmbedCardState }) {
  switch (state.kind) {
    case "parsing":
      return (
        <>
          Extracting text from page {state.pagesDone} of {state.pagesTotal}
        </>
      );
    case "parsed":
    case "serverError":
      return (
        <>
          {state.pageCount} pages &middot; {state.file.sizeLabel}
        </>
      );
    case "uploading":
      return <>Uploading text</>;
    case "job":
      return <>{state.detail}</>;
    default:
      return null;
  }
}

function FileAction({
  state,
  handlers,
}: {
  state: EmbedCardState;
  handlers: EmbedCardHandlers;
}) {
  switch (state.kind) {
    case "parsing":
      return (
        <Button variant="ghost" size="sm" onClick={handlers.onCancel}>
          Cancel
        </Button>
      );
    case "parsed":
    case "serverError":
      return (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Remove file"
          onClick={handlers.onRemove}
        >
          <X />
        </Button>
      );
    // No spinner while uploading. The Embed button already carries one.
    case "uploading":
      return null;
    // Same for a job still running: the button spins and the file name
    // shimmers, so a third moving thing would only repeat them.
    case "job":
      return state.status === "ready" ? <ReadyPill /> : null;
    default:
      return null;
  }
}

/** The one state the run rests at, and it does not move. */
function ReadyPill() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">
      <CircleCheck className="size-3" aria-hidden />
      Ready
    </span>
  );
}

/* ---------------------------------------------------------- footer actions */

/**
 * Embed is never disabled as a validation gate. Pressing it with no file
 * produces a message under the zone instead, which is something the reader can
 * act on rather than a dead control with no explanation. It is only disabled
 * while work is genuinely in flight.
 */
function FooterActions({
  state,
  handlers,
}: {
  state: EmbedCardState;
  handlers: EmbedCardHandlers;
}) {
  if (state.kind === "job" && state.status === "ready") {
    return (
      <div className="flex justify-end">
        <Button type="button" onClick={handlers.onOpenChat}>
          Open chat
        </Button>
      </div>
    );
  }

  // Reading the pages, sending them, and indexing them are one wait to the
  // person watching, so one spinner covers all three and the label never
  // changes. Swapping either partway would read as the work starting over at
  // the moment it is furthest along.
  if (
    state.kind === "parsing" ||
    state.kind === "uploading" ||
    state.kind === "job"
  ) {
    return (
      <div className="flex justify-end">
        <Button disabled>
          <LoaderCircle className="animate-spin" />
          Embed
        </Button>
      </div>
    );
  }

  return (
    <div className="flex justify-end">
      <Button type="submit">Embed</Button>
    </div>
  );
}
