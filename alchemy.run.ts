import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";

import { EMBEDDING_DIMENSIONS } from "./src/server/embedding-config.ts";
import {
  INGEST_QUEUE_MAX_CONCURRENCY,
  INGEST_QUEUE_MAX_RETRIES,
} from "./src/server/ingestion/config.ts";

export const Database = Cloudflare.D1.Database("Database", {
  migrationsDir: "./migrations",
});

export const PageTextBucket = Cloudflare.R2.Bucket("PageTextBucket");

export const IngestQueue = Cloudflare.Queues.Queue("IngestQueue");

export const IngestDeadLetterQueue = Cloudflare.Queues.Queue(
  "IngestDeadLetterQueue",
);

export const VectorIndex = Cloudflare.Vectorize.Index("VectorIndex", {
  dimensions: EMBEDDING_DIMENSIONS,
  metric: "cosine",
});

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

export default Alchemy.Stack(
  "Rag",
  {
    providers: Cloudflare.providers(),
    state: Alchemy.localState(),
  },
  Effect.gen(function* () {
    yield* Database;
    yield* PageTextBucket;
    const deadLetterQueue = yield* IngestDeadLetterQueue;
    const ingestQueue = yield* IngestQueue;
    const vectorIndex = yield* VectorIndex;
    const app = yield* App;

    yield* Cloudflare.Vectorize.MetadataIndex("DocIdMetadataIndex", {
      indexName: vectorIndex.indexName,
      propertyName: "docId",
      indexType: "string",
    });

    yield* Cloudflare.Queues.Consumer("IngestConsumer", {
      queueId: ingestQueue.queueId,
      scriptName: app.workerName,
      deadLetterQueue: deadLetterQueue.queueName,
      settings: {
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
