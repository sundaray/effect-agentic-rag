import { Schema } from "effect";
import { Tool, Toolkit } from "effect/unstable/ai";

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
});

export const searchDocumentToolkit = Toolkit.make(searchDocumentTool);
