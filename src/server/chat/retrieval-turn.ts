import { LanguageModel, type Prompt } from "effect/unstable/ai";

import { makeSearchDocumentToolkit } from "@/server/chat/tools/search-document";

export function runRetrievalTurn(docId: string, prompt: Prompt.Prompt) {
  return LanguageModel.generateText({
    prompt,
    toolkit: makeSearchDocumentToolkit(docId),
    toolChoice: "required",
  });
}

export function runAnswerTurn(prompt: Prompt.Prompt) {
  return LanguageModel.streamText({
    prompt,
    toolChoice: "none",
  });
}
