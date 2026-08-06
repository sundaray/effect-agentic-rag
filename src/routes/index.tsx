import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { SavedDocuments } from "@/components/home/saved-documents";
import { UploadForm } from "@/components/upload/upload-form";

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  // Held here rather than read out of the form, because the list below is what
  // needs it: the file being embedded right now belongs to the panel, not to
  // the list of things already embedded.
  const [activeDocId, setActiveDocId] = useState<string>();

  return (
    <main className="grid min-h-screen place-items-center bg-background px-6 py-12 text-foreground">
      <div className="flex w-full max-w-md flex-col gap-6">
        <div className="flex flex-col gap-2 text-center">
          <h1 className="font-heading text-3xl font-semibold tracking-tight">
            Chat with PDF
          </h1>
        </div>

        <UploadForm onActiveDocument={setActiveDocId} />

        {/*
          The saved list lives in localStorage, which the server cannot read, so
          it cannot be part of the first HTML. `ClientOnly` keeps the subtree off
          the server entirely, which both avoids a hydration mismatch and stops
          the store's layer from ever being built where `localStorage` does not
          exist.

          The fallback is nothing rather than a skeleton on purpose. A first
          visit has no documents, and a skeleton would promise a section that
          then resolves to empty.
        */}
        <ClientOnly>
          <SavedDocuments excludeDocId={activeDocId} />
        </ClientOnly>
      </div>
    </main>
  );
}
