import { and, asc, desc, eq, exists } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Clock, Context, Crypto, Data, Effect, Layer } from "effect";
import type { D1Database } from "@cloudflare/workers-types";

import {
  conversationTable,
  messageTable,
} from "@/server/chat/conversation-table";

type ConversationRepoOperation =
  | "ensureConversation"
  | "createConversation"
  | "listConversations"
  | "renameConversation"
  | "deleteConversation"
  | "setAutomaticTitle"
  | "listRecentMessages"
  | "listConversationMessages"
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
  readonly sourcePages: ReadonlyArray<number>;
  readonly createdAt: number;
};

export type ConversationRecord = {
  readonly id: string;
  readonly docId: string;
  readonly title: string;
  readonly titleSource: "automatic" | "manual";
  readonly createdAt: number;
  readonly updatedAt: number;
};

export class ConversationRepo extends Context.Service<
  ConversationRepo,
  {
    readonly ensureConversation: (
      conversationId: string,
      docId: string,
    ) => Effect.Effect<void, ConversationRepoError>;

    readonly createConversation: (
      docId: string,
    ) => Effect.Effect<ConversationRecord, ConversationRepoError>;

    readonly listConversations: (
      docId: string,
    ) => Effect.Effect<
      ReadonlyArray<ConversationRecord>,
      ConversationRepoError
    >;

    readonly renameConversation: (
      conversationId: string,
      docId: string,
      title: string,
    ) => Effect.Effect<ConversationRecord | null, ConversationRepoError>;

    readonly deleteConversation: (
      conversationId: string,
      docId: string,
    ) => Effect.Effect<boolean, ConversationRepoError>;

    readonly setAutomaticTitle: (
      conversationId: string,
      title: string,
    ) => Effect.Effect<void, ConversationRepoError>;

    readonly listRecentMessages: (
      conversationId: string,
      limit: number,
    ) => Effect.Effect<
      ReadonlyArray<ConversationMessage>,
      ConversationRepoError
    >;

    readonly listConversationMessages: (
      conversationId: string,
      docId: string,
    ) => Effect.Effect<
      ReadonlyArray<ConversationMessage>,
      ConversationRepoError
    >;

    readonly appendMessage: (
      conversationId: string,
      role: "user" | "assistant",
      content: string,
      sourcePages?: ReadonlyArray<number>,
    ) => Effect.Effect<ConversationMessage, ConversationRepoError>;
  }
>()("rag/ConversationRepo") {}

export function conversationRepoLayer(d1Database: D1Database) {
  const db = drizzle(d1Database);

  return Layer.effect(
    ConversationRepo,
    Effect.gen(function* () {
      const cryptoService = yield* Crypto.Crypto;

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

      function randomUUID(
        operation: ConversationRepoOperation,
        conversationId: string,
      ) {
        return cryptoService.randomUUIDv4.pipe(
          Effect.mapError(
            (error) =>
              new ConversationRepoError({
                operation,
                conversationId,
                cause: String(error),
              }),
          ),
        );
      }

      function ensureConversation(conversationId: string, docId: string) {
        return Clock.currentTimeMillis.pipe(
          Effect.flatMap((now) =>
            runQuery("ensureConversation", conversationId, async () => {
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
            }),
          ),
        );
      }

      function createConversation(docId: string) {
        return Effect.gen(function* () {
          const conversationId = yield* randomUUID("createConversation", docId);
          const now = yield* Clock.currentTimeMillis;

          return yield* runQuery(
            "createConversation",
            conversationId,
            async () => {
              const conversation = {
                id: conversationId,
                docId,
                title: "New chat",
                titleSource: "automatic" as const,
                createdAt: now,
                updatedAt: now,
              } satisfies ConversationRecord;

              await db.insert(conversationTable).values(conversation);
              return conversation;
            },
          );
        });
      }

      function listConversations(docId: string) {
        return runQuery("listConversations", docId, async () => {
          const rows = await db
            .select({
              id: conversationTable.id,
              docId: conversationTable.docId,
              title: conversationTable.title,
              titleSource: conversationTable.titleSource,
              createdAt: conversationTable.createdAt,
              updatedAt: conversationTable.updatedAt,
            })
            .from(conversationTable)
            .where(
              and(
                eq(conversationTable.docId, docId),
                exists(
                  db
                    .select({ id: messageTable.id })
                    .from(messageTable)
                    .where(
                      eq(
                        messageTable.conversationId,
                        conversationTable.id,
                      ),
                    ),
                ),
              ),
            )
            .orderBy(
              desc(conversationTable.updatedAt),
              desc(conversationTable.id),
            );

          return rows as ReadonlyArray<ConversationRecord>;
        });
      }

      function renameConversation(
        conversationId: string,
        docId: string,
        title: string,
      ) {
        return Clock.currentTimeMillis.pipe(
          Effect.flatMap((now) =>
            runQuery("renameConversation", conversationId, async () => {
              const rows = await db
                .update(conversationTable)
                .set({ title, titleSource: "manual", updatedAt: now })
                .where(
                  and(
                    eq(conversationTable.id, conversationId),
                    eq(conversationTable.docId, docId),
                  ),
                )
                .returning({
                  id: conversationTable.id,
                  docId: conversationTable.docId,
                  title: conversationTable.title,
                  titleSource: conversationTable.titleSource,
                  createdAt: conversationTable.createdAt,
                  updatedAt: conversationTable.updatedAt,
                });

              return (rows[0] as ConversationRecord | undefined) ?? null;
            }),
          ),
        );
      }

      function deleteConversation(conversationId: string, docId: string) {
        return runQuery("deleteConversation", conversationId, async () => {
          const rows = await db
            .delete(conversationTable)
            .where(
              and(
                eq(conversationTable.id, conversationId),
                eq(conversationTable.docId, docId),
              ),
            )
            .returning({ id: conversationTable.id });

          return rows.length > 0;
        });
      }

      function setAutomaticTitle(conversationId: string, title: string) {
        return runQuery("setAutomaticTitle", conversationId, async () => {
          await db
            .update(conversationTable)
            .set({ title })
            .where(
              and(
                eq(conversationTable.id, conversationId),
                eq(conversationTable.titleSource, "automatic"),
                eq(conversationTable.title, "New chat"),
              ),
            );
        });
      }

      function listRecentMessages(conversationId: string, limit: number) {
        return runQuery("listRecentMessages", conversationId, async () => {
          const rows = await db
            .select({
              id: messageTable.id,
              conversationId: messageTable.conversationId,
              role: messageTable.role,
              content: messageTable.content,
              sourcePages: messageTable.sourcePages,
              createdAt: messageTable.createdAt,
            })
            .from(messageTable)
            .where(eq(messageTable.conversationId, conversationId))
            .orderBy(desc(messageTable.createdAt), desc(messageTable.id))
            .limit(limit);

          return rows.reverse() as ReadonlyArray<ConversationMessage>;
        });
      }

      function listConversationMessages(
        conversationId: string,
        docId: string,
      ) {
        return runQuery(
          "listConversationMessages",
          conversationId,
          async () => {
            const rows = await db
              .select({
                id: messageTable.id,
                conversationId: messageTable.conversationId,
                role: messageTable.role,
                content: messageTable.content,
                sourcePages: messageTable.sourcePages,
                createdAt: messageTable.createdAt,
              })
              .from(messageTable)
              .innerJoin(
                conversationTable,
                and(
                  eq(conversationTable.id, messageTable.conversationId),
                  eq(conversationTable.docId, docId),
                ),
              )
              .where(eq(messageTable.conversationId, conversationId))
              .orderBy(asc(messageTable.createdAt), asc(messageTable.id));

            return rows as ReadonlyArray<ConversationMessage>;
          },
        );
      }

      function appendMessage(
        conversationId: string,
        role: "user" | "assistant",
        content: string,
        sourcePages: ReadonlyArray<number> = [],
      ) {
        return Effect.gen(function* () {
          const messageId = yield* randomUUID("appendMessage", conversationId);
          const now = yield* Clock.currentTimeMillis;

          return yield* runQuery("appendMessage", conversationId, async () => {
            const message = {
              id: messageId,
              conversationId,
              role,
              content,
              sourcePages,
              createdAt: now,
            } satisfies ConversationMessage;

            await db.insert(messageTable).values(message);
            await db
              .update(conversationTable)
              .set({ updatedAt: now })
              .where(eq(conversationTable.id, conversationId));

            return message;
          });
        });
      }

      return ConversationRepo.of({
        ensureConversation,
        createConversation,
        listConversations,
        renameConversation,
        deleteConversation,
        setAutomaticTitle,
        listRecentMessages,
        listConversationMessages,
        appendMessage,
      });
    }),
  );
}
