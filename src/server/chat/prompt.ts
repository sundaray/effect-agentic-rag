import { Prompt } from "effect/unstable/ai";

const systemInstruction = `You answer questions about a single document.

Before answering, use search_document to find passages relevant to the user's question.
When search results are present, answer using only those passages. Do not use outside knowledge and do not guess.
If the passages do not answer the question, say that the document does not cover it.
Write plain prose. Do not use Markdown.`;

export function documentPrompt(question: string) {
  return Prompt.make([
    {
      role: "system",
      content: systemInstruction,
    },
    {
      role: "user",
      content: question,
    },
  ]);
}

export const noContextAnswer =
  "I could not find anything about that in this document.";
