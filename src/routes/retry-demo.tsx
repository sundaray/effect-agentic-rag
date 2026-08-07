import { createFileRoute } from "@tanstack/react-router";

import { EmbedCard, type EmbedCardState } from "@/components/embed/embed-card";

/**
 * Every state of the home page card, side by side, with nothing wired up.
 *
 * The cards below are the real `EmbedCard`, not mockups, so what is on this
 * page is exactly what the app renders. No handlers are passed, so the drop
 * zone accepts nothing and Embed swallows its own submit.
 */

export const Route = createFileRoute("/retry-demo")({
  component: StatesGallery,
});

const file = {
  fileName: "annual-report-2025.pdf",
  sizeLabel: "2.4 MB",
} as const;

type Entry = {
  readonly title: string;
  readonly when: string;
  readonly state: EmbedCardState;
};

const beforeUpload: ReadonlyArray<Entry> = [
  {
    title: "Idle",
    when: "First load, and anything the reader has cleared.",
    state: { kind: "idle" },
  },
  {
    title: "Drag over",
    when: "A PDF is over the zone. Anything else gets a no-drop cursor from the browser and never reaches this state.",
    state: { kind: "dragOver" },
  },
  {
    title: "Parsing",
    when: "pdf.js is walking the pages. The bar is the real fraction, and Cancel drops everything.",
    state: { kind: "parsing", file, pagesDone: 17, pagesTotal: 42 },
  },
  {
    title: "Parsed",
    when: "Text is out. This is the only state where Embed can be pressed with a file attached.",
    state: { kind: "parsed", file, pageCount: 42 },
  },
  {
    title: "Uploading",
    when: "POST /api/documents is in flight. Text, not the file: pdf.js runs in the browser and the PDF never leaves it.",
    state: { kind: "uploading", file },
  },
];

const running: ReadonlyArray<Entry> = [
  {
    title: "Job pending",
    when: "The server has the text and the queue has not picked it up yet.",
    state: { kind: "job", file, status: "pending", detail: "Preparing text" },
  },
  {
    title: "Job processing",
    when: "Chunking and embedding. The file name shimmers, the button spins, and nothing else moves.",
    state: {
      kind: "job",
      file,
      status: "processing",
      detail: "Embedding text",
    },
  },
  {
    title: "Job processing, poll failed",
    when: "One status request could not be answered. That says nothing about the job, so the card carries on and the banner carries the doubt.",
    state: {
      kind: "job",
      file,
      status: "processing",
      detail: "Embedding text",
      alert: "Could not reach the server. Check your connection and try again.",
    },
  },
  {
    title: "Ready",
    when: "The one success state, and the only line in the past tense. The only pill left in the card, and it does not move.",
    state: {
      kind: "job",
      file,
      status: "ready",
      detail: "Embeddings indexed",
    },
  },
];

const errors: ReadonlyArray<Entry> = [
  {
    title: "Server error",
    when: "The request itself failed. Nothing is wrong with the file, the pages are still in memory, and Embed resends the same body.",
    state: {
      kind: "serverError",
      file,
      pageCount: 42,
      message:
        "Could not reach the server. Check your connection and try again.",
    },
  },
  {
    title: "Rejected before opening",
    when: "Not a PDF, over 50MB, empty, or several files at once. The schema decides, and pdf.js never runs.",
    state: {
      kind: "error",
      message: "Select a single PDF. Only one document can be embedded at a time.",
    },
  },
  {
    title: "Password protected",
    when: "pdf.js opened it and could not read it. The file is unusable, so its card goes.",
    state: {
      kind: "error",
      message:
        "This PDF is password protected. Remove the password and try again.",
    },
  },
  {
    title: "No selectable text",
    when: "A scan with no text layer. Same treatment: unusable, so no card.",
    state: {
      kind: "error",
      message: "No text could be read from this PDF. Try a different one.",
    },
  },
  {
    title: "Embedding failed",
    when: "The queue gave up after 3 attempts. The card clears itself, so the drop zone is live again.",
    state: { kind: "error", message: "Embedding failed. Please try again." },
  },
  {
    title: "Document lost",
    when: "The server is reachable and has never heard of this id. Waiting cannot fix that, so the run ends the same way a failure does.",
    state: {
      kind: "error",
      message: "We lost track of this document. Please try again.",
    },
  },
];

function StatesGallery() {
  return (
    <main className="min-h-screen bg-background px-6 py-12 text-foreground">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-12">
        <header className="flex flex-col gap-2">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Temporary page
          </p>
          <h1 className="font-heading text-3xl font-semibold tracking-tight">
            Every state of the embed card
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            The real component in fixed states, nothing wired up. Two rules run
            through all of it: one spinner for the whole wait, and a card only
            for a file that is still worth keeping.
          </p>
        </header>

        <Section
          title="Before the upload"
          lead="Everything that happens in the browser, before the server has heard anything."
          entries={beforeUpload}
        />
        <Section
          title="While it runs"
          lead="A docId exists and the status is being polled every two seconds."
          entries={running}
        />
        <Section
          title="When it goes wrong"
          lead="The file stays only when the file is still good. Everything else clears back to a working drop zone with the reason above it."
          entries={errors}
        />
      </div>
    </main>
  );
}

function Section({
  title,
  lead,
  entries,
}: {
  title: string;
  lead: string;
  entries: ReadonlyArray<Entry>;
}) {
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-1 border-b border-border pb-3">
        <h2 className="font-heading text-xl font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{lead}</p>
      </div>

      {/*
        Columns wide enough for the card's own max-width. Anything narrower
        squeezes it below the width it has on the home page, and the file row
        starts truncating text that never truncates in the real thing.
      */}
      <div className="grid gap-8 [grid-template-columns:repeat(auto-fill,minmax(28rem,1fr))]">
        {entries.map((entry) => (
          <figure key={entry.title} className="flex flex-col gap-3">
            <figcaption className="flex flex-col gap-1">
              <span className="text-sm font-medium">{entry.title}</span>
              <span className="text-xs text-muted-foreground">
                {entry.when}
              </span>
              <code className="mt-1 w-fit rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                {describe(entry.state)}
              </code>
            </figcaption>
            <EmbedCard state={entry.state} />
          </figure>
        ))}
      </div>
    </section>
  );
}

/** The state value itself, so the picture and the type stay tied together. */
function describe(state: EmbedCardState) {
  if (state.kind === "job") return `job / ${state.status}`;
  return state.kind;
}
