import { LanguageModel } from "effect/unstable/ai";

import { makeSearchDocumentToolkit } from "@/server/chat/tools/search-document";

export function runRetrievalTurn(docId: string, question: string) {
  return LanguageModel.generateText({
    prompt: [
      {
        role: "system",
        content:
          "Use search_document to find passages that help answer the user's question.",
      },
      {
        role: "user",
        content: question,
      },
    ],
    toolkit: makeSearchDocumentToolkit(docId),
    toolChoice: "required",
  });
}
