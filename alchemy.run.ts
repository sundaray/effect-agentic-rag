import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";

import { EMBEDDING_DIMENSIONS } from "./src/server/embedding-config.ts";
import {
  INGEST_QUEUE_MAX_CONCURRENCY,
  INGEST_QUEUE_MAX_RETRIES,
} from "./src/server/ingestion/config.ts";

/* ============================================================
 * Resources
 *
 * These are declarations, not deployments. Nothing is created until
 * the Stack at the bottom yields them.
 * ============================================================ */

export const Database = Cloudflare.D1.Database("Database", {
  migrationsDir: "./migrations",
});

export const PageTextBucket = Cloudflare.R2.Bucket("PageTextBucket");

export const IngestQueue = Cloudflare.Queues.Queue("IngestQueue");

export const IngestDeadLetterQueue = Cloudflare.Queues.Queue(
  "IngestDeadLetterQueue",
);

// The index and the embeddings stored in it must agree on dimensions, so both
// read the same constant. Changing it means rebuilding the index and
// re-embedding every document.
export const VectorIndex = Cloudflare.Vectorize.Index("VectorIndex", {
  dimensions: EMBEDDING_DIMENSIONS,
  metric: "cosine",
});

/* ============================================================
 * The Worker
 *
 * One Worker serves the app and consumes the queue. Its entry is
 * src/server.ts, which TanStack Start picks up by convention.
 * ============================================================ */

export const App = Cloudflare.Website.Vite("App", {
  env: {
    DB: Database,
    PAGE_TEXT: PageTextBucket,
    INGEST_QUEUE: IngestQueue,
    VECTOR_INDEX: VectorIndex,
    OPENAI_API_KEY: Config.redacted("OPENAI_API_KEY"),
  },
});

export type WorkerEnv = Cloudflare.InferEnv<typeof App>;

/* ============================================================
 * The Stack
 * ============================================================ */

export default Alchemy.Stack(
  "Rag",
  {
    providers: Cloudflare.providers(),
    // State lives in .alchemy/state, which is gitignored. Deleting that folder
    // orphans the Cloudflare resources it tracks, so tear down with
    // `pnpm run destroy` before removing it.
    state: Alchemy.localState(),
  },
  Effect.gen(function* () {
    yield* Database;
    yield* PageTextBucket;
    const deadLetterQueue = yield* IngestDeadLetterQueue;
    const ingestQueue = yield* IngestQueue;
    const vectorIndex = yield* VectorIndex;
    const app = yield* App;

    // Vectorize can only filter on a metadata property that has an index,
    // and every retrieval filters by docId.
    yield* Cloudflare.Vectorize.MetadataIndex("DocIdMetadataIndex", {
      indexName: vectorIndex.indexName,
      propertyName: "docId",
      indexType: "string",
    });

    // Points the queue at this Worker's `queue` export.
    yield* Cloudflare.Queues.Consumer("IngestConsumer", {
      queueId: ingestQueue.queueId,
      scriptName: app.workerName,
      deadLetterQueue: deadLetterQueue.queueName,
      settings: {
        // One document per invocation, so a bad message cannot take down
        // the other documents batched with it.
        batchSize: 1,
        maxRetries: INGEST_QUEUE_MAX_RETRIES,
        maxConcurrency: INGEST_QUEUE_MAX_CONCURRENCY,
      },
    });

    return {
      url: app.url,
    };
  }),
);
