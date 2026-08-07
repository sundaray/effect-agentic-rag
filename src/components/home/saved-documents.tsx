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

/**
 * The documents this browser has already embedded, as links into their chats.
 *
 * Only documents that can answer a question appear. One that is still indexing
 * is absent rather than shown greyed out, because the drop zone above is where
 * a job in flight is reported, and a row that cannot be pressed is noise. It
 * arrives on its own when the status poll turns ready, with no reload.
 *
 * Until each answer comes back the row is a placeholder, because localStorage
 * already knows how many documents are down here and only the server can say
 * whether each one is ready. Without that the whole section, heading included,
 * appeared out of nothing whenever the first response landed.
 *
 * Renders nothing at all when there is nothing to list, so a first visit shows
 * the drop zone and no empty state under it.
 */
export function SavedDocuments({
  excludeDocId,
}: {
  /**
   * The document the drop zone is currently reporting on. It is left out so a
   * file that just finished embedding is not on screen twice, once as the
   * panel's Open chat button and once as a row.
   */
  readonly excludeDocId?: string;
}) {
  const { rows, gone } = useAtomValue(documentRowsAtom);
  const setSaved = useAtomSet(savedDocumentsAtom);

  // Joined rather than passed as an array, because the derived atom builds a
  // fresh one on every run and the effect should fire on the ids changing, not
  // on the array's identity changing.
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

/**
 * Holds a row's place while its status is in flight.
 *
 * `aria-hidden` because there is nothing here to announce, and the section
 * above is already marked busy.
 *
 * The bar is 16px of grey inside 20px of space. `text-sm` gives the real row's
 * file name a 20px line, so a bare 16px bar would make this row four pixels
 * shorter and shift everything below it the moment the name arrived.
 */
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
