import { ClientOnly, Link, createFileRoute } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import { useState } from "react";

import { EmbedForm } from "@/components/embed/embed-form";
import { SavedDocuments } from "@/components/home/saved-documents";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/embed")({
  component: EmbedPage,
});

function EmbedPage() {
  const [activeDocId, setActiveDocId] = useState<string>();

  return (
    <main className="grid min-h-svh place-items-center bg-background px-6 py-12 text-foreground">
      <div className="flex w-full max-w-md flex-col gap-6">
        <Link
          to="/"
          className={cn(
            buttonVariants({ variant: "link", size: "sm" }),
            "group w-fit gap-1.5 px-0 text-muted-foreground transition-colors hover:text-foreground hover:no-underline",
          )}
        >
          <ArrowLeftIcon className="transition-transform group-hover:-translate-x-0.5" />
          Back to chat
        </Link>

        <h1 className="text-left font-heading text-3xl font-semibold tracking-tight">
          Embed PDF
        </h1>

        <EmbedForm onActiveDocument={setActiveDocId} />

        <ClientOnly>
          <SavedDocuments excludeDocId={activeDocId} />
        </ClientOnly>
      </div>
    </main>
  );
}
