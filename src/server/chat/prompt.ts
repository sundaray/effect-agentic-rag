import { Prompt } from "effect/unstable/ai";
import { ConversationMessage } from "@/server/chat/conversation-repo";

const systemInstruction = `You answer questions about a single document.

Before answering, use search_document to find passages relevant to the user's question.
When search results are present, answer using only those passages. Do not use outside knowledge and do not guess.
If the search results do not answer the question, say that the document does not cover it.
Write plain prose. Do not use Markdown.`;

export function documentPrompt(
  question: string,
  history: ReadonlyArray<ConversationMessage>,
) {
  return Prompt.make([
    {
      role: "system",
      content: systemInstruction,
    },
    ...history.map((message) => ({
      role: message.role,
      content: message.content,
    })),
    {
      role: "user",
      content: question,
    },
  ]);
}
