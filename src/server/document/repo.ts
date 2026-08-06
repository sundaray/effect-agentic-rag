import { and, eq, isNull, lte, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Context, Data, Effect, Layer } from "effect";
import type { D1Database } from "@cloudflare/workers-types";

import type { DocumentStatus, DocumentStatusValue } from "./schemas";
import { documentsTable } from "./table";

/* ============================================================
 * Errors (server-internal, never cross the wire)
 * ============================================================ */

type DocumentRepoOperation =
  | "reservePendingUpload"
  | "claimForProcessing"
  | "releaseForRetry"
  | "markReady"
  | "markFailed"
  | "findStatus";

export class DocumentRepoError extends Data.TaggedError("DocumentRepoError")<{
  readonly operation: DocumentRepoOperation;
  readonly docId: string;
  readonly cause: string;
}> {}

/* ============================================================
 * Domain values
 * ============================================================ */

export interface ReservePendingUploadInput {
  readonly candidateDocId: string;
  readonly idempotencyKey: string;
  readonly requestHash: string;
  readonly r2Key: string;
  readonly fileName: string;
  readonly pipelineVersion: number;
}

export interface UploadReservation {
  readonly docId: string;
  readonly requestHash: string;
  readonly r2Key: string;
  readonly pipelineVersion: number;
  readonly status: DocumentStatusValue;
  readonly leaseExpiresAt: number | null;
}

export interface ClaimForProcessingInput {
  readonly docId: string;
  readonly processingToken: string;
  readonly now: number;
  readonly leaseExpiresAt: number;
}

export type ProcessingClaim =
  | {
      readonly _tag: "Claimed";
      readonly attemptCount: number;
      readonly r2Key: string;
      readonly pipelineVersion: number;
    }
  | { readonly _tag: "Busy"; readonly retryAfterSeconds: number }
  | { readonly _tag: "Terminal" }
  | { readonly _tag: "Missing" }
  | { readonly _tag: "RetrySoon" };

/* ============================================================
 * 1. DEFINITION
 * ============================================================ */

export class DocumentRepo extends Context.Service<
  DocumentRepo,
  {
    reservePendingUpload: (
      input: ReservePendingUploadInput,
    ) => Effect.Effect<UploadReservation, DocumentRepoError>;

    claimForProcessing: (
      input: ClaimForProcessingInput,
    ) => Effect.Effect<ProcessingClaim, DocumentRepoError>;

    releaseForRetry: (
      docId: string,
      processingToken: string,
    ) => Effect.Effect<boolean, DocumentRepoError>;

    markReady: (
      docId: string,
      processingToken: string,
      chunkCount: number,
    ) => Effect.Effect<boolean, DocumentRepoError>;

    markFailed: (
      docId: string,
      processingToken: string,
      errorMessage: string,
    ) => Effect.Effect<boolean, DocumentRepoError>;

    findStatus: (
      docId: string,
    ) => Effect.Effect<DocumentStatus | null, DocumentRepoError>;
  }
>()("rag/DocumentRepo") {}

/* ============================================================
 * 2. IMPLEMENTATION
 * ============================================================ */

export function documentRepoLayer(d1Database: D1Database) {
  const db = drizzle(d1Database);

  function runQuery<Result>(
    operation: DocumentRepoOperation,
    docId: string,
    query: () => PromiseLike<Result>,
  ) {
    return Effect.tryPromise({
      try: query,
      catch: (error) =>
        new DocumentRepoError({ operation, docId, cause: String(error) }),
    }).pipe(
      Effect.tapError((error) =>
        Effect.logError("D1 query failed", error).pipe(
          Effect.annotateLogs({
            method: `DocumentRepo.${operation}`,
            docId,
          }),
        ),
      ),
    );
  }

  // Insert once per idempotency key, then return the row that won.
  function reservePendingUpload(input: ReservePendingUploadInput) {
    return runQuery("reservePendingUpload", input.candidateDocId, async () => {
      const now = Date.now();
      const insertedRows = await db
        .insert(documentsTable)
        .values({
          id: input.candidateDocId,
          idempotencyKey: input.idempotencyKey,
          requestHash: input.requestHash,
          r2Key: input.r2Key,
          fileName: input.fileName,
          pipelineVersion: input.pipelineVersion,
          status: "pending",
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing({ target: documentsTable.idempotencyKey })
        .returning({
          docId: documentsTable.id,
          requestHash: documentsTable.requestHash,
          r2Key: documentsTable.r2Key,
          pipelineVersion: documentsTable.pipelineVersion,
          status: documentsTable.status,
          leaseExpiresAt: documentsTable.leaseExpiresAt,
        });

      const insertedRow = insertedRows[0];
      if (insertedRow !== undefined) {
        return insertedRow satisfies UploadReservation;
      }

      const existingRows = await db
        .select({
          docId: documentsTable.id,
          requestHash: documentsTable.requestHash,
          r2Key: documentsTable.r2Key,
          pipelineVersion: documentsTable.pipelineVersion,
          status: documentsTable.status,
          leaseExpiresAt: documentsTable.leaseExpiresAt,
        })
        .from(documentsTable)
        .where(eq(documentsTable.idempotencyKey, input.idempotencyKey))
        .limit(1);

      const existingRow = existingRows[0];
      if (existingRow === undefined) {
        throw new Error("The upload reservation disappeared after a conflict.");
      }

      return existingRow satisfies UploadReservation;
    });
  }

  // Claim a pending job or take over a processing job whose lease expired.
  function claimForProcessing(input: ClaimForProcessingInput) {
    return runQuery("claimForProcessing", input.docId, async () => {
      const claimedRows = await db
        .update(documentsTable)
        .set({
          status: "processing",
          processingToken: input.processingToken,
          leaseExpiresAt: input.leaseExpiresAt,
          attemptCount: sql<number>`${documentsTable.attemptCount} + 1`,
          updatedAt: input.now,
        })
        .where(
          and(
            eq(documentsTable.id, input.docId),
            or(
              eq(documentsTable.status, "pending"),
              and(
                eq(documentsTable.status, "processing"),
                or(
                  isNull(documentsTable.leaseExpiresAt),
                  lte(documentsTable.leaseExpiresAt, input.now),
                ),
              ),
            ),
          ),
        )
        .returning({
          attemptCount: documentsTable.attemptCount,
          r2Key: documentsTable.r2Key,
          pipelineVersion: documentsTable.pipelineVersion,
        });

      const claimedRow = claimedRows[0];
      if (claimedRow !== undefined) {
        return {
          _tag: "Claimed",
          attemptCount: claimedRow.attemptCount,
          r2Key: claimedRow.r2Key,
          pipelineVersion: claimedRow.pipelineVersion,
        } satisfies ProcessingClaim;
      }

      const currentRows = await db
        .select({
          status: documentsTable.status,
          leaseExpiresAt: documentsTable.leaseExpiresAt,
        })
        .from(documentsTable)
        .where(eq(documentsTable.id, input.docId))
        .limit(1);

      const currentRow = currentRows[0];
      if (currentRow === undefined) {
        return { _tag: "Missing" } satisfies ProcessingClaim;
      }

      if (
        currentRow.status === "ready" ||
        currentRow.status === "failed"
      ) {
        return { _tag: "Terminal" } satisfies ProcessingClaim;
      }

      if (
        currentRow.status === "processing" &&
        currentRow.leaseExpiresAt !== null &&
        currentRow.leaseExpiresAt > input.now
      ) {
        return {
          _tag: "Busy",
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((currentRow.leaseExpiresAt - input.now) / 1_000),
          ),
        } satisfies ProcessingClaim;
      }

      return { _tag: "RetrySoon" } satisfies ProcessingClaim;
    });
  }

  // Return a retryable job to pending only while this worker owns the lease.
  function releaseForRetry(docId: string, processingToken: string) {
    return runQuery("releaseForRetry", docId, () =>
      db
        .update(documentsTable)
        .set({
          status: "pending",
          processingToken: null,
          leaseExpiresAt: null,
          updatedAt: Date.now(),
        })
        .where(
          and(
            eq(documentsTable.id, docId),
            eq(documentsTable.status, "processing"),
            eq(documentsTable.processingToken, processingToken),
          ),
        )
        .returning({ id: documentsTable.id }),
    ).pipe(Effect.map((releasedRows) => releasedRows.length > 0));
  }

  // Finish only while this worker still owns the processing token.
  function markReady(
    docId: string,
    processingToken: string,
    chunkCount: number,
  ) {
    return runQuery("markReady", docId, () =>
      db
        .update(documentsTable)
        .set({
          status: "ready",
          processingToken: null,
          leaseExpiresAt: null,
          chunkCount,
          error: null,
          updatedAt: Date.now(),
        })
        .where(
          and(
            eq(documentsTable.id, docId),
            eq(documentsTable.status, "processing"),
            eq(documentsTable.processingToken, processingToken),
          ),
        )
        .returning({ id: documentsTable.id }),
    ).pipe(Effect.map((readyRows) => readyRows.length > 0));
  }

  // Store public failure copy only while this worker owns the processing token.
  function markFailed(
    docId: string,
    processingToken: string,
    errorMessage: string,
  ) {
    return runQuery("markFailed", docId, () =>
      db
        .update(documentsTable)
        .set({
          status: "failed",
          processingToken: null,
          leaseExpiresAt: null,
          error: errorMessage,
          updatedAt: Date.now(),
        })
        .where(
          and(
            eq(documentsTable.id, docId),
            eq(documentsTable.status, "processing"),
            eq(documentsTable.processingToken, processingToken),
          ),
        )
        .returning({ id: documentsTable.id }),
    ).pipe(Effect.map((failedRows) => failedRows.length > 0));
  }

  // Read the status that the browser polls.
  function findStatus(docId: string) {
    return runQuery("findStatus", docId, () =>
      db
        .select({
          docId: documentsTable.id,
          fileName: documentsTable.fileName,
          status: documentsTable.status,
          chunkCount: documentsTable.chunkCount,
          error: documentsTable.error,
        })
        .from(documentsTable)
        .where(eq(documentsTable.id, docId))
        .limit(1),
    ).pipe(Effect.map((rows) => rows[0] ?? null));
  }

  return Layer.succeed(
    DocumentRepo,
    DocumentRepo.of({
      reservePendingUpload,
      claimForProcessing,
      releaseForRetry,
      markReady,
      markFailed,
      findStatus,
    }),
  );
}
