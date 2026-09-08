import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

export const conversationTable = sqliteTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    docId: text("doc_id").notNull(),
    title: text("title").notNull().default("New chat"),
    titleSource: text("title_source", {
      enum: ["automatic", "manual"],
    })
      .notNull()
      .default("automatic"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("conversations_doc_id_idx").on(table.docId),
    index("conversations_doc_updated_idx").on(
      table.docId,
      table.updatedAt,
      table.id,
    ),
  ],
);

export const messageTable = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id").notNull(),
    role: text("role", {
      enum: ["user", "assistant"],
    }).notNull(),
    content: text("content").notNull(),
    sourcePages: text("source_pages", { mode: "json" })
      .$type<ReadonlyArray<number>>()
      .notNull()
      .default(sql`'[]'`),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    check("messages_role_check", sql`${table.role} IN ('user', 'assistant')`),
    index("messages_conversation_created_idx").on(
      table.conversationId,
      table.createdAt,
      table.id,
    ),
  ],
);
