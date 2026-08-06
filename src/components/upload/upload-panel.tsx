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
  FileX,
  LoaderCircle,
  Lock,
  RotateCcw,
  ScanText,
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
 * Presentational only. This component takes the state as a prop and renders it.
 * It exists so every state of the homepage can be reviewed side by side before
 * any of the real logic (React Hook Form, pdf.js, Effect Atom) is wired up.
 */

export type FileSummary = {
  readonly fileName: string;
  readonly sizeLabel: string;
};

export type UploadPanelState =
  /** First load. Nothing selected. */
  | { readonly kind: "idle" }
  /** A PDF is being dragged over the zone. */
  | { readonly kind: "dragOver" }
  /** Something that is not a PDF is being dragged over the zone. */
  | { readonly kind: "dragRejected" }
  /** The file was rejected before it was ever opened, so there is no file card. */
  | { readonly kind: "fieldError"; readonly message: string }
  /** pdf.js is walking the pages in the browser. */
  | {
      readonly kind: "parsing";
      readonly file: FileSummary;
      readonly pagesDone: number;
      readonly pagesTotal: number;
    }
  /** Text extracted. Embed is now enabled. */
  | {
      readonly kind: "parsed";
      readonly file: FileSummary;
      readonly pageCount: number;
    }
  /** pdf.js opened the file and then failed. */
  | {
      readonly kind: "parseError";
      readonly file: FileSummary;
      readonly message: string;
      readonly icon: "lock" | "corrupt" | "scan" | "alert";
    }
  /** POST /api/documents is in flight. */
  | {
      readonly kind: "uploading";
      readonly file: FileSummary;
      readonly pageCount: number;
    }
  /** The request failed. The file is still selected so Embed can be retried. */
  | {
      readonly kind: "serverError";
      readonly file: FileSummary;
      readonly pageCount: number;
      readonly message: string;
    }
  /** A docId exists and GET /api/documents/:docId is being polled. */
  | {
      readonly kind: "job";
      readonly file: FileSummary;
      readonly status: "pending" | "processing" | "ready" | "failed";
      readonly detail: string;
      readonly alert?: string;
    };

/**
 * Every handler is optional so the states gallery can render the panel with no
 * behaviour attached.
 */
export type UploadPanelHandlers = {
  readonly onSelectFiles?: (files: ReadonlyArray<File>) => void;
  readonly onCancel?: () => void;
  readonly onRemove?: () => void;
  readonly onOpenChat?: () => void;
};

export function UploadPanel({
  state,
  handlers = {},
}: {
  state: UploadPanelState;
  handlers?: UploadPanelHandlers;
}) {
  const isDisabled =
    state.kind === "parsing" ||
    state.kind === "uploading" ||
    state.kind === "job";

  return (
    <div className="flex w-full max-w-md flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <DropArea state={state} isDisabled={isDisabled} handlers={handlers} />
      <FieldError state={state} />
      <FileRow state={state} handlers={handlers} />
      <AlertBanner state={state} />
      <FooterActions state={state} handlers={handlers} />
    </div>
  );
}

/* ---------------------------------------------------------------- drop area */

function DropArea({
  state,
  isDisabled,
  handlers,
}: {
  state: UploadPanelState;
  isDisabled: boolean;
  handlers: UploadPanelHandlers;
}) {
  const forceDropTarget = state.kind === "dragOver";
  const isInvalid = state.kind === "fieldError";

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
          isInvalid && "border-destructive/50 bg-destructive/5",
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

/* ------------------------------------------------------------- field error */

function FieldError({ state }: { state: UploadPanelState }) {
  if (state.kind !== "fieldError") return null;

  return (
    <p
      role="alert"
      className="flex items-start gap-1.5 text-xs text-destructive"
    >
      <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>{state.message}</span>
    </p>
  );
}

/* ---------------------------------------------------------------- file card */

function FileRow({
  state,
  handlers,
}: {
  state: UploadPanelState;
  handlers: UploadPanelHandlers;
}) {
  if (
    state.kind === "idle" ||
    state.kind === "dragOver" ||
    state.kind === "dragRejected" ||
    state.kind === "fieldError"
  ) {
    return null;
  }

  // While the request is in flight the attachment is inert. The only progress
  // signal is the spinner on the Embed button.
  const isInert = state.kind === "uploading";

  return (
    <div className="flex flex-col gap-2">
      <Attachment
        state={attachmentStateFor(state)}
        className={cn("w-full", isInert && "pointer-events-none")}
        aria-disabled={isInert || undefined}
      >
        <AttachmentMedia>
          <FileIcon state={state} />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>{state.file.fileName}</AttachmentTitle>
          {/*
            The description truncates by default, which is right for a meta
            line but wrong for a failure reason. Let those wrap in full.
          */}
          <AttachmentDescription
            className={cn(
              state.kind === "parseError" &&
                "overflow-visible whitespace-normal text-clip",
            )}
          >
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

/** Maps a panel state onto the Attachment component's own state prop. */
function attachmentStateFor(
  state: UploadPanelState,
): "idle" | "uploading" | "processing" | "error" | "done" {
  switch (state.kind) {
    case "parsing":
      return "processing";
    case "uploading":
      return "uploading";
    case "parseError":
    case "serverError":
      return "error";
    case "job":
      if (state.status === "failed") return "error";
      if (state.status === "ready") return "done";
      return "processing";
    default:
      return "done";
  }
}

function FileIcon({ state }: { state: UploadPanelState }) {
  if (state.kind === "parseError") {
    const Icon =
      state.icon === "lock"
        ? Lock
        : state.icon === "scan"
          ? ScanText
          : state.icon === "corrupt"
            ? FileX
            : CircleAlert;
    return <Icon aria-hidden />;
  }
  return <FileText aria-hidden />;
}

function FileMeta({ state }: { state: UploadPanelState }) {
  switch (state.kind) {
    case "parsing":
      return (
        <>
          Extracting text from page {state.pagesDone} of {state.pagesTotal}
        </>
      );
    case "parsed":
      return (
        <>
          {state.pageCount} pages &middot; {state.file.sizeLabel}
        </>
      );
    // The reason lives here so the error is not signalled by color alone.
    case "parseError":
      return <>{state.message}</>;
    case "uploading":
      return <>Uploading {state.pageCount} pages of text</>;
    case "serverError":
      return (
        <>
          {state.pageCount} pages &middot; {state.file.sizeLabel}
        </>
      );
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
  state: UploadPanelState;
  handlers: UploadPanelHandlers;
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
    case "parseError":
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
    case "job":
      return <StatusPill status={state.status} />;
    default:
      return null;
  }
}

function StatusPill({
  status,
}: {
  status: "pending" | "processing" | "ready" | "failed";
}) {
  const base =
    "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium";

  if (status === "pending") {
    return (
      <span className={cn(base, "bg-muted text-muted-foreground")}>Pending</span>
    );
  }
  if (status === "processing") {
    return (
      <span className={cn(base, "bg-muted text-foreground")}>
        <LoaderCircle className="size-3 animate-spin" aria-hidden />
        Processing
      </span>
    );
  }
  if (status === "ready") {
    return (
      <span className={cn(base, "bg-primary text-primary-foreground")}>
        <CircleCheck className="size-3" aria-hidden />
        Ready
      </span>
    );
  }
  return (
    <span className={cn(base, "bg-destructive/10 text-destructive")}>
      <CircleAlert className="size-3" aria-hidden />
      Failed
    </span>
  );
}

/* ------------------------------------------------------------ alert banner */

function AlertBanner({ state }: { state: UploadPanelState }) {
  const message =
    state.kind === "serverError"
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

/* ---------------------------------------------------------- footer actions */

/**
 * Embed is never disabled as a validation gate. Pressing it with no file
 * produces a field error under the zone instead, which is a message the user
 * can act on rather than a dead control with no explanation. It is only
 * disabled while work is genuinely in flight.
 */
function FooterActions({
  state,
  handlers,
}: {
  state: UploadPanelState;
  handlers: UploadPanelHandlers;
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

  if (state.kind === "job" && state.status === "failed") {
    return (
      <div className="flex justify-end">
        <Button type="submit" variant="outline">
          <RotateCcw />
          Try again
        </Button>
      </div>
    );
  }

  if (state.kind === "job") {
    return (
      <div className="flex justify-end">
        <Button disabled>Embed</Button>
      </div>
    );
  }

  if (state.kind === "uploading") {
    return (
      <div className="flex justify-end">
        <Button disabled>
          <LoaderCircle className="animate-spin" />
          Embedding
        </Button>
      </div>
    );
  }

  // Extraction is real work in flight, and there is nothing to send until it
  // finishes, so this is a busy state rather than a validation gate.
  if (state.kind === "parsing") {
    return (
      <div className="flex justify-end">
        <Button disabled>Embed</Button>
      </div>
    );
  }

  return (
    <div className="flex justify-end">
      <Button type="submit">
        {state.kind === "serverError" ? "Try again" : "Embed"}
      </Button>
    </div>
  );
}
