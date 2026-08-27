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

export const documentStatusEndpoint = HttpApiEndpoint.get(
  "getDocumentStatus",
  "/:docId",
  {
    params: { docId: Schema.String },
    success: documentStatusSchema,
    error: [DocumentNotFoundError, DocumentDbError],
  },
);

export const documentsGroup = HttpApiGroup.make("documents")
  .add(ingestDocumentEndpoint)
  .add(documentStatusEndpoint)
  .prefix("/api/documents");
