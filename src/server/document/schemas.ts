import { Schema } from "effect";
import { HttpApiSchema } from "effect/unstable/httpapi";

export const pdfPageSchema = Schema.Struct({
  page: Schema.Int,
  text: Schema.String,
});

export type PdfPage = typeof pdfPageSchema.Type;

export const ingestPayloadSchema = Schema.Struct({
  fileName: Schema.String,
  pages: Schema.Array(pdfPageSchema),
});

export type IngestPayload = typeof ingestPayloadSchema.Type;

export const idempotencyKeySchema = Schema.String.check(Schema.isUUID(4));

export type IdempotencyKey = typeof idempotencyKeySchema.Type;

export const ingestAcceptedSchema = Schema.Struct({
  docId: Schema.String,
}).pipe(HttpApiSchema.status(202));

export const documentStatusValueSchema = Schema.Literals([
  "pending",
  "processing",
  "ready",
  "failed",
]);

export type DocumentStatusValue = typeof documentStatusValueSchema.Type;

export const documentStatusSchema = Schema.Struct({
  docId: Schema.String,
  fileName: Schema.String,
  status: documentStatusValueSchema,
  chunkCount: Schema.NullOr(Schema.Number),
  error: Schema.NullOr(Schema.String),
});

export type DocumentStatus = typeof documentStatusSchema.Type;
