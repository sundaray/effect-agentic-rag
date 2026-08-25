import { Context, Effect, Layer } from "effect";

import {
  type EmbeddingError,
  EmbeddingService,
} from "../adapters/embedding-service";
import {
  type RetrievedChunk,
  type VectorStoreError,
  VectorStoreService,
} from "../adapters/vector-store-service";

/* ============================================================
 * 1. DEFINITION
 * ============================================================ */
export class RetrievalService extends Context.Service<
  RetrievalService,
  {
    searchDocument: (
      docId: string,
      query: string,
    ) => Effect.Effect<
      ReadonlyArray<RetrievedChunk>,
      EmbeddingError | VectorStoreError
    >;
  }
>()("rag/RetrievalService") {}

/* ============================================================
 * 2. IMPLEMENTATION
 * ============================================================ */
export const retrievalServiceLive = Layer.effect(
  RetrievalService,
  Effect.gen(function* () {
    const embedding = yield* EmbeddingService;
    const vectorStore = yield* VectorStoreService;

    function searchDocument(docId: string, query: string) {
      return embedding
        .embedQuery(query)
        .pipe(
          Effect.flatMap((queryVector) =>
            vectorStore.retrieveChunks(docId, queryVector, 4),
          ),
        );
    }

    return RetrievalService.of({ searchDocument });
  }),
);
