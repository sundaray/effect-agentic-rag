import { Effect, Schema } from "effect";
import { Tool, Toolkit } from "effect/unstable/ai";

import type { EmbeddingError } from "@/server/adapters/embedding-service";
import type { VectorStoreError } from "@/server/adapters/vector-store-service";
import { RetrievalService } from "@/server/retrieval/service";

export class SearchDocumentError extends Schema.TaggedErrorClass<SearchDocumentError>()(
  "SearchDocumentError",
  {
    retryable: Schema.Boolean,
    rateLimited: Schema.Boolean,
    cause: Schema.String,
  },
) {}

function searchDocumentFailure(error: EmbeddingError | VectorStoreError) {
  return new SearchDocumentError({
    retryable: error.retryable,
    rateLimited: error._tag === "EmbeddingError" && error.rateLimited,
    cause: error.cause,
  });
}

const retrievedChunkSchema = Schema.Struct({
  text: Schema.String,
  page: Schema.Int,
  score: Schema.Number,
});

export const searchDocumentTool = Tool.make("search_document", {
  description:
    "Search the current document for passages relevant to a focused query.",
  parameters: Schema.Struct({
    query: Schema.String,
  }),
  success: Schema.Array(retrievedChunkSchema),
  failure: SearchDocumentError,
});

export const searchDocumentToolkit = Toolkit.make(searchDocumentTool);

export function makeSearchDocumentToolkit(docId: string) {
  return searchDocumentToolkit.pipe(
    Effect.provide(
      searchDocumentToolkit.toLayer(
        Effect.gen(function* () {
          const retrieval = yield* RetrievalService;

          return searchDocumentToolkit.of({
            search_document: ({ query }) =>
              retrieval
                .searchDocument(docId, query)
                .pipe(Effect.mapError(searchDocumentFailure)),
          });
        }),
      ),
    ),
  );
}
