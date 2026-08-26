import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Context, Data, Effect, Layer } from "effect";
import type { D1Database } from "@cloudflare/workers-types";

import {
  conversationTable,
  messageTable,
} from "@/server/chat/conversation-table";

type ConversationRepoOperation =
  | "ensureConversation"
  | "listMessages"
  | "appendMessage";

export class ConversationRepoError extends Data.TaggedError(
  "ConversationRepoError",
)<{
  readonly operation: ConversationRepoOperation;
  readonly conversationId: string;
  readonly cause: string;
}> {}

export type ConversationMessage = {
  readonly id: string;
  readonly conversationId: string;
  readonly role: "user" | "assistant";
  readonly content: string;
  readonly createdAt: number;
};

export class ConversationRepo extends Context.Service<
  ConversationRepo,
  {
    readonly ensureConversation: (
      conversationId: string,
      docId: string,
    ) => Effect.Effect<void, ConversationRepoError>;

    readonly listMessages: (
      conversationId: string,
      limit: number,
    ) => Effect.Effect<
      ReadonlyArray<ConversationMessage>,
      ConversationRepoError
    >;

    readonly appendMessage: (
      conversationId: string,
      role: "user" | "assistant",
      content: string,
    ) => Effect.Effect<ConversationMessage, ConversationRepoError>;
  }
>()("rag/ConversationRepo") {}

export function conversationRepoLayer(d1Database: D1Database) {
  const db = drizzle(d1Database);

  function runQuery<Result>(
    operation: ConversationRepoOperation,
    conversationId: string,
    query: () => PromiseLike<Result>,
  ) {
    return Effect.tryPromise({
      try: query,
      catch: (error) =>
        new ConversationRepoError({
          operation,
          conversationId,
          cause: String(error),
        }),
    });
  }

  function ensureConversation(conversationId: string, docId: string) {
    return runQuery("ensureConversation", conversationId, async () => {
      const existing = await db
        .select({
          id: conversationTable.id,
          docId: conversationTable.docId,
        })
        .from(conversationTable)
        .where(eq(conversationTable.id, conversationId))
        .limit(1);

      const existingConversation = existing[0];

      if (existingConversation === undefined) {
        const now = Date.now();

        await db.insert(conversationTable).values({
          id: conversationId,
          docId,
          createdAt: now,
          updatedAt: now,
        });

        return;
      }

      if (existingConversation.docId !== docId) {
        throw new Error("Conversation doesn't belong to this document.");
      }
    });
  }

  function listMessages(conversationId: string, limit: number) {
    return runQuery("listMessages", conversationId, async () => {
      const rows = await db
        .select({
          id: messageTable.id,
          conversationId: messageTable.conversationId,
          role: messageTable.role,
          content: messageTable.content,
          createdAt: messageTable.createdAt,
        })
        .from(messageTable)
        .where(eq(messageTable.conversationId, conversationId))
        .orderBy(asc(messageTable.createdAt), asc(messageTable.id))
        .limit(limit);

      return rows as ReadonlyArray<ConversationMessage>;
    });
  }

  function appendMessage(
    conversationId: string,
    role: "user" | "assistant",
    content: string,
  ) {
    return runQuery("appendMessage", conversationId, async () => {
      const now = Date.now();
      const message = {
        id: crypto.randomUUID(),
        conversationId,
        role,
        content,
        createdAt: now,
      } satisfies ConversationMessage;

      await db.insert(messageTable).values(message);
      await db
        .update(conversationTable)
        .set({ updatedAt: now })
        .where(eq(conversationTable.id, conversationId));

      return message;
    });
  }

  return Layer.succeed(
    ConversationRepo,
    ConversationRepo.of({
      ensureConversation,
      listMessages,
      appendMessage,
    }),
  );
}
