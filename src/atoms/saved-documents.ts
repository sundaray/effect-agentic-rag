import { Schema } from "effect";
import { KeyValueStore } from "effect/unstable/persistence";
import { Atom, AsyncResult } from "effect/unstable/reactivity";

import { documentStatusAtom } from "@/atoms/document";

/**
 * The documents this browser has embedded.
 *
 * There is no account in this app, so the browser is the only thing that knows
 * which uploads belong to the person looking at the screen. The server can
 * answer "what is the status of this document", but only from an id, and it has
 * no way to list the ids that are this reader's. That list lives here.
 *
 * localStorage rather than a cookie because none of this is ever needed by the
 * server: the ids only exist to be turned into status requests from the client.
 * The cost of that choice is that the home page cannot render the list until
 * hydration, which is why the section is wrapped in `ClientOnly`.
 */
export const savedDocumentSchema = Schema.Struct({
  docId: Schema.String,
  fileName: Schema.String,
});

export type SavedDocument = typeof savedDocumentSchema.Type;

const savedDocumentsSchema = Schema.Array(savedDocumentSchema);

/**
 * Newest first, oldest dropped past this point. Every entry on the home page
 * costs one status request, so this is the bound on that fan-out as much as it
 * is a bound on the list's length.
 */
export const MAX_SAVED_DOCUMENTS = 20;

/**
 * `layerStorage` reads `globalThis.localStorage` when the layer is built, which
 * on the server is `undefined`. Nothing here is mounted during server render,
 * so that never happens: `ClientOnly` keeps the whole subtree off the server.
 */
const localStorageRuntime = Atom.runtime(
  KeyValueStore.layerStorage(() => globalThis.localStorage),
);

/**
 * Read with `useAtomValue`, write with `useAtomSet`. The schema is what makes a
 * hand-edited or stale localStorage value fail to decode instead of arriving in
 * a component as a wrongly shaped object.
 */
export const savedDocumentsAtom = Atom.kvs({
  runtime: localStorageRuntime,
  key: "rag.saved-documents",
  schema: savedDocumentsSchema,
  defaultValue: (): ReadonlyArray<SavedDocument> => [],
});

/**
 * Puts a document at the front, without duplicating one that is already there.
 * Re-embedding the same file is a new document with a new id, so matching on
 * the id is right: two entries with the same name are two real documents.
 */
export function withSavedDocument(
  saved: ReadonlyArray<SavedDocument>,
  document: SavedDocument,
): ReadonlyArray<SavedDocument> {
  return [
    document,
    ...saved.filter((entry) => entry.docId !== document.docId),
  ].slice(0, MAX_SAVED_DOCUMENTS);
}

/** Drops one document, used when the server no longer has it. */
export function withoutSavedDocument(
  saved: ReadonlyArray<SavedDocument>,
  docId: string,
): ReadonlyArray<SavedDocument> {
  return saved.filter((entry) => entry.docId !== docId);
}

/**
 * One row per saved document, in the order they are saved, each either a
 * document that can answer a question or a placeholder for an answer that has
 * not come back yet. Plus the ids that no longer exist to be asked.
 *
 * One ordered list rather than two, because a placeholder has to fill in where
 * it already sits. Two lists would put every placeholder below every row, and
 * a row would jump the moment its status landed.
 *
 * A derived atom rather than a hook per row, because the number of rows changes
 * and hooks cannot. Reading `documentStatusAtom` here also keeps the polling in
 * one place: each id is watched once, however many components read this.
 */
export type DocumentRow =
  | { readonly kind: "ready"; readonly document: SavedDocument }
  | { readonly kind: "waiting"; readonly document: SavedDocument };

export const documentRowsAtom = Atom.make((get) => {
  const saved = get(savedDocumentsAtom);

  const rows: Array<DocumentRow> = [];
  const gone: Array<string> = [];

  for (const document of saved) {
    const status = get(documentStatusAtom(document.docId));

    AsyncResult.builder(status)
      // Still asking. localStorage already knows this document exists, so the
      // list holds its place rather than leaving a gap that fills in later.
      .onInitial(() => {
        rows.push({ kind: "waiting", document });
      })
      // The server is reachable and does not have it. Someone else's link, or
      // a database that was reset under a dev build.
      .onErrorTag("DocumentNotFoundError", () => {
        gone.push(document.docId);
      })
      // The database could not answer, and the status stream does not ask
      // again, so a placeholder here would pulse forever. That is the server's
      // problem rather than a statement about this document, so nothing is
      // dropped over it either.
      .onErrorTag("DocumentDbError", () => {})
      .onFailure(() => {})
      .onSuccess((value) => {
        if (value.status === "ready") {
          rows.push({ kind: "ready", document });
          return;
        }
        // Indexing is over and it cannot answer. Keeping it would mean a row
        // that never becomes usable, so the list lets it go. The reader already
        // saw the failure in the drop zone when it happened.
        if (value.status === "failed") {
          gone.push(document.docId);
        }
      })
      .exhaustive();
  }

  return { rows, gone } as const;
});
