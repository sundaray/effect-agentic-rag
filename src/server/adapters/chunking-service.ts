import { Context, Data, Effect, Layer } from "effect";
import { Document } from "@langchain/core/documents";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";

export interface PageText {
  readonly text: string;
  readonly page: number;
}

export interface TextChunk {
  readonly text: string;
  readonly page: number;
}

export class ChunkingError extends Data.TaggedError("ChunkingError")<{
  readonly cause: string;
}> {}

/* ============================================================
 * 1. DEFINITION
 * ============================================================ */
export class ChunkingService extends Context.Service<
  ChunkingService,
  {
    chunkPages: (
      pages: ReadonlyArray<PageText>,
    ) => Effect.Effect<ReadonlyArray<TextChunk>, ChunkingError>;
  }
>()("rag/ChunkingService") {}

/* ============================================================
 * 2. IMPLEMENTATION
 * ============================================================ */

export const chunkingServiceLive = Layer.sync(ChunkingService, () => {
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: 1000,
    chunkOverlap: 200,
  });

  function chunkPages(pages: ReadonlyArray<PageText>) {
    return Effect.tryPromise({
      try: () => {
        const pageDocuments = pages.map(
          (pageText) =>
            new Document({
              pageContent: pageText.text,
              metadata: { page: pageText.page },
            }),
        );
        return splitter.splitDocuments(pageDocuments);
      },
      catch: (error) => new ChunkingError({ cause: String(error) }),
    }).pipe(
      Effect.map((chunkDocuments) =>
        chunkDocuments.map((chunkDocument) => ({
          text: chunkDocument.pageContent,
          page: Number(chunkDocument.metadata.page ?? 0),
        })),
      ),
      Effect.tapError((error) =>
        Effect.logError("Chunking failed", error).pipe(
          Effect.annotateLogs({
            method: "ChunkingService.chunkPages",
            pageCount: pages.length,
          }),
        ),
      ),
    );
  }
  return ChunkingService.of({ chunkPages });
});
