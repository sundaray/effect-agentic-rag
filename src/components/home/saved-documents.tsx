import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { ChevronRightIcon, FileTextIcon } from "lucide-react";
import { useEffect } from "react";

import {
  documentRowsAtom,
  savedDocumentsAtom,
  withoutSavedDocument,
} from "@/atoms/saved-documents";
import { Skeleton } from "@/components/ui/skeleton";

export function SavedDocuments({
  excludeDocId,
}: {
  readonly excludeDocId?: string;
}) {
  const { rows, gone } = useAtomValue(documentRowsAtom);
  const setSaved = useAtomSet(savedDocumentsAtom);

  const goneIds = gone.join(" ");

  useEffect(() => {
    if (goneIds === "") {
      return;
    }
    setSaved((saved) => goneIds.split(" ").reduce(withoutSavedDocument, saved));
  }, [goneIds, setSaved]);

  const visible = rows.filter((row) => row.document.docId !== excludeDocId);

  if (visible.length === 0) {
    return null;
  }

  return (
    <section
      className="flex w-full max-w-md flex-col gap-3"
      aria-busy={visible.some((row) => row.kind === "waiting") || undefined}
    >
      <h2 className="text-sm font-medium text-muted-foreground">
        Ready to chat
      </h2>
      <ul className="flex flex-col gap-2">
        {visible.map((row) => (
          <li key={row.document.docId}>
            {row.kind === "ready" ? (
              <Link
                to="/chat/$docId"
                params={{ docId: row.document.docId }}
                className="group flex items-center gap-3 rounded-lg border border-border bg-card p-3 transition-colors hover:bg-accent"
              >
                <FileTextIcon
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {row.document.fileName}
                </span>
                <ChevronRightIcon
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  aria-hidden
                />
              </Link>
            ) : (
              <WaitingRow />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function WaitingRow() {
  return (
    <div
      aria-hidden
      className="flex items-center gap-3 rounded-lg border border-border bg-card p-3"
    >
      <Skeleton className="size-4 shrink-0 rounded" />
      <Skeleton className="my-0.5 h-4 w-40 max-w-full" />
    </div>
  );
}
