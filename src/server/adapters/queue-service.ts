import { Context, Data, Effect, Layer, Schema } from "effect";
import type { Queue as WorkerQueue } from "@cloudflare/workers-types";

/* ============================================================
 * The ingest job message
 * ============================================================ */
export const ingestJobSchema = Schema.Struct({
  docId: Schema.String,
});

export type IngestJob = typeof ingestJobSchema.Type;

/* ============================================================
 * Errors
 * ============================================================ */
export class QueueSendError extends Data.TaggedError("QueueSendError")<{
  readonly docId: string;
  readonly cause: unknown;
}> {}

/* ============================================================
 * 1. DEFINITION
 * ============================================================ */
export class QueueService extends Context.Service<
  QueueService,
  {
    enqueueIngestJob: (job: IngestJob) => Effect.Effect<void, QueueSendError>;
  }
>()("rag/QueueService") {}

/* ============================================================
 * 2. IMPLEMENTATION
 * ============================================================ */

export function queueServiceLive(ingestQueue: WorkerQueue<IngestJob>) {
  // ============================================
  // Send one job message to the ingest queue
  // ============================================
  function enqueueIngestJob(job: IngestJob) {
    return Effect.tryPromise({
      try: () => ingestQueue.send(job, { contentType: "json" }),
      catch: (error) =>
        new QueueSendError({ docId: job.docId, cause: String(error) }),
    }).pipe(
      Effect.asVoid,
      Effect.tapError((error) =>
        Effect.logError("Queue operation failed", error).pipe(
          Effect.annotateLogs({
            method: "QueueService.enqueueIngestJob",
            docId: job.docId,
          }),
        ),
      ),
    );
  }

  return Layer.succeed(QueueService, QueueService.of({ enqueueIngestJob }));
}
