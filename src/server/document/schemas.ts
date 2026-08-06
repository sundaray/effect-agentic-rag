import { Schema } from "effect";
import { HttpApiSchema } from "effect/unstable/httpapi";

// One page of text, extracted by pdf.js in the browser
export const pdfPageSchema = Schema.Struct({
  page: Schema.Int,
  text: Schema.String,
});

export type PdfPage = typeof pdfPageSchema.Type;

// POST /api/documents - JSON body
export const ingestPayloadSchema = Schema.Struct({
  fileName: Schema.String,
  pages: Schema.Array(pdfPageSchema),
});

export type IngestPayload = typeof ingestPayloadSchema.Type;

export const idempotencyKeySchema = Schema.String.check(Schema.isUUID(4));

export type IdempotencyKey = typeof idempotencyKeySchema.Type;

// POST /api/documents - 202 Accepted
export const ingestAcceptedSchema = Schema.Struct({
  docId: Schema.String,
}).pipe(HttpApiSchema.status(202));

// Mirrors the `document.status` column in D1
export const documentStatusValueSchema = Schema.Literals([
  "pending",
  "processing",
  "ready",
  "failed",
]);

export type DocumentStatusValue = typeof documentStatusValueSchema.Type;

// GET /api/documents/:docId - response the polling UI consumes
export const documentStatusSchema = Schema.Struct({
  docId: Schema.String,
  fileName: Schema.String,
  status: documentStatusValueSchema,
  chunkCount: Schema.NullOr(Schema.Number),
  error: Schema.NullOr(Schema.String),
});

export type DocumentStatus = typeof documentStatusSchema.Type;
