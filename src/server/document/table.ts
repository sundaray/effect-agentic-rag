import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const documentsTable = sqliteTable(
  "documents",
  {
    id: text("id").primaryKey(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    requestHash: text("request_hash").notNull(),
    r2Key: text("r2_key").notNull(),
    fileName: text("filename").notNull(),
    pipelineVersion: integer("pipeline_version").notNull().default(1),
    status: text("status", {
      enum: ["pending", "processing", "ready", "failed"],
    })
      .notNull()
      .default("pending"),
    processingToken: text("processing_token"),
    leaseExpiresAt: integer("lease_expires_at"),
    attemptCount: integer("attempt_count").notNull().default(0),
    chunkCount: integer("chunk_count"),
    error: text("error"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check(
      "documents_status_check",
      sql`${table.status} IN ('pending', 'processing', 'ready', 'failed')`,
    ),
    check(
      "documents_attempt_count_check",
      sql`${table.attemptCount} >= 0`,
    ),
    check(
      "documents_processing_lease_check",
      sql`(
        (${table.status} = 'processing' AND ${table.processingToken} IS NOT NULL AND ${table.leaseExpiresAt} IS NOT NULL)
        OR
        (${table.status} <> 'processing' AND ${table.processingToken} IS NULL AND ${table.leaseExpiresAt} IS NULL)
      )`,
    ),
  ],
);
