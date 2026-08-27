import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { EmbedForm } from "@/components/embed/embed-form";
import { SavedDocuments } from "@/components/home/saved-documents";

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  const [activeDocId, setActiveDocId] = useState<string>();

  return (
    <main className="grid min-h-screen place-items-center bg-background px-6 py-12 text-foreground">
      <div className="flex w-full max-w-md flex-col gap-6">
        <div className="flex flex-col gap-2 text-center">
          <h1 className="font-heading text-3xl font-semibold tracking-tight">
            Chat with PDF
          </h1>
        </div>

        <EmbedForm onActiveDocument={setActiveDocId} />

        <ClientOnly>
          <SavedDocuments excludeDocId={activeDocId} />
        </ClientOnly>
      </div>
    </main>
  );
}
