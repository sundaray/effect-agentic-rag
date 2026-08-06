import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";

import {
  DocumentDbError,
  DocumentNotFoundError,
  IdempotencyConflictError,
  IngestRetryableError,
} from "./errors";
import {
  documentStatusSchema,
  idempotencyKeySchema,
  ingestAcceptedSchema,
  ingestPayloadSchema,
} from "./schemas";

// POST /api/documents - accept a PDF, enqueue ingestion, reply 202 {docId}
export const ingestDocumentEndpoint = HttpApiEndpoint.post(
  "ingestDocument",
  "/",
  {
    headers: { "idempotency-key": idempotencyKeySchema },
    payload: ingestPayloadSchema,
    success: ingestAcceptedSchema,
    error: [IdempotencyConflictError, IngestRetryableError],
  },
);

// GET /api/documents/:docId - job status for the polling UI
export const documentStatusEndpoint = HttpApiEndpoint.get(
  "getDocumentStatus",
  "/:docId",
  {
    params: { docId: Schema.String },
    success: documentStatusSchema,
    error: [DocumentNotFoundError, DocumentDbError],
  },
);

// The document sub-domians group
export const documentsGroup = HttpApiGroup.make("documents")
  .add(ingestDocumentEndpoint)
  .add(documentStatusEndpoint)
  .prefix("/api/documents");
