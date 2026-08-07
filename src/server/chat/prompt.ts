import type { ChatMessage } from "../adapters/chat-completion-service";
import type { RetrievedChunk } from "../adapters/vector-store-service";

/* ============================================================
 * Grounding
 * ============================================================ */

// The whole of the grounding rule, in one string. The model is told what to do
// when the context does not answer the question, because the alternative is
// that it quietly invents something plausible.
//
// This no longer asks for a short answer. It used to, and the model read that
// as a ceiling: one sentence, with names and dates dropped that it had in
// front of it. Nothing replaces the word, so the length of an answer is now
// the length of what retrieval found.
//
// The Markdown line is here because the answer is rendered as plain text, so
// asterisks the model writes for emphasis reach the reader as asterisks.
//
// Page numbers are not mentioned. They are rendered under the answer from the
// retrieval result instead, which is the same information from a source that
// cannot invent it.
const systemInstruction = `You answer questions about a single document.

Use only the excerpts in the context below. Do not use outside knowledge and do not guess.
If the context does not answer the question, say that the document does not cover it.
Keep answers plain. Write plain prose. Do not use Markdown.`;

// Each excerpt keeps its page number, which is the only reason page is stored
// in the vector metadata.
function formatContext(chunks: ReadonlyArray<RetrievedChunk>) {
  return chunks
    .map((chunk) => `[page ${chunk.page}]\n${chunk.text}`)
    .join("\n\n");
}

export function groundedPrompt(
  chunks: ReadonlyArray<RetrievedChunk>,
  question: string,
): ReadonlyArray<ChatMessage> {
  return [
    { role: "system", content: systemInstruction },
    {
      role: "user",
      content: `Context:\n\n${formatContext(chunks)}\n\nQuestion: ${question}`,
    },
  ];
}

// Retrieval found nothing to work with. Sending an empty context to the model
// spends tokens to be told what we already know, so the answer is written here
// instead. It reads as an ordinary answer rather than a failure, because for
// the reader that is what it is.
export const noContextAnswer =
  "I could not find anything about that in this document.";
