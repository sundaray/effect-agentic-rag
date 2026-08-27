import { Schema } from "effect";
import { KeyValueStore } from "effect/unstable/persistence";
import { Atom, AsyncResult } from "effect/unstable/reactivity";

import { documentStatusAtom } from "@/atoms/document";

export const savedDocumentSchema = Schema.Struct({
  docId: Schema.String,
  fileName: Schema.String,
});

export type SavedDocument = typeof savedDocumentSchema.Type;

const savedDocumentsSchema = Schema.Array(savedDocumentSchema);

export const MAX_SAVED_DOCUMENTS = 20;

const localStorageRuntime = Atom.runtime(
  KeyValueStore.layerStorage(() => globalThis.localStorage),
);

export const savedDocumentsAtom = Atom.kvs({
  runtime: localStorageRuntime,
  key: "rag.saved-documents",
  schema: savedDocumentsSchema,
  defaultValue: (): ReadonlyArray<SavedDocument> => [],
});

export function withSavedDocument(
  saved: ReadonlyArray<SavedDocument>,
  document: SavedDocument,
): ReadonlyArray<SavedDocument> {
  return [
    document,
    ...saved.filter((entry) => entry.docId !== document.docId),
  ].slice(0, MAX_SAVED_DOCUMENTS);
}

export function withoutSavedDocument(
  saved: ReadonlyArray<SavedDocument>,
  docId: string,
): ReadonlyArray<SavedDocument> {
  return saved.filter((entry) => entry.docId !== docId);
}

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
      .onInitial(() => {
        rows.push({ kind: "waiting", document });
      })
      .onErrorTag("DocumentNotFoundError", () => {
        gone.push(document.docId);
      })
      .onErrorTag("DocumentDbError", () => {})
      .onFailure(() => {})
      .onSuccess((value) => {
        if (value.status === "ready") {
          rows.push({ kind: "ready", document });
          return;
        }
        if (value.status === "failed") {
          gone.push(document.docId);
        }
      })
      .exhaustive();
  }

  return { rows, gone } as const;
});
