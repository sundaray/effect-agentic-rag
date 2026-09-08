import { Config, ConfigProvider, Effect, Layer } from "effect";
import { HttpApiBuilder } from "effect/unstable/httpapi";
import { FetchHttpClient } from "effect/unstable/http";
import {
  OpenAiClient,
  OpenAiEmbeddingModel,
  OpenAiLanguageModel,
} from "@effect/ai-openai";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";

import { embeddingServiceLive } from "./adapters/embedding-service";
import { chunkingServiceLive } from "./adapters/chunking-service";
import { queueServiceLive } from "./adapters/queue-service";
import { storageServiceLive } from "./adapters/storage-service";
import { vectorStoreServiceLive } from "./adapters/vector-store-service";
import { retrievalServiceLive } from "./retrieval/service";
import { ragApi } from "./api";
import { chatGroupLayer } from "./chat/endpoint-handlers";
import { chatServiceLive } from "./chat/service";
import { conversationRepoLayer } from "./chat/conversation-repo";
import { documentsGroupLayer } from "./document/endpoint-handlers";
import { documentRepoLayer } from "./document/repo";
import { documentServiceLive } from "./document/service";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL } from "./embedding-config";
import { WorkerEnvironment, workerEnvironmentLive } from "./env";

const CHAT_MODEL = "gpt-5.4-mini-2026-03-17";

const openAiClientLive = OpenAiClient.layerConfig({
  apiKey: Config.redacted("OPENAI_API_KEY"),
}).pipe(Layer.provide(FetchHttpClient.layer));

const languageModelLive = OpenAiLanguageModel.layer({
  model: CHAT_MODEL,
  config: { store: false },
}).pipe(Layer.provide(openAiClientLive));

const embeddingModelLive = OpenAiEmbeddingModel.layer({
  model: EMBEDDING_MODEL,
  config: { dimensions: EMBEDDING_DIMENSIONS, encoding_format: "float" },
}).pipe(Layer.provide(openAiClientLive));

export function servicesLayer() {
  return Layer.unwrap(
    Effect.gen(function* () {
      const env = yield* WorkerEnvironment;
      const conversationRepoLive = conversationRepoLayer(env.DB).pipe(
        Layer.provide(NodeCrypto.layer),
      );
      const adapterServices = Layer.mergeAll(
        NodeCrypto.layer,
        documentRepoLayer(env.DB),
        conversationRepoLive,
        storageServiceLive(env.PAGE_TEXT),
        queueServiceLive(env.INGEST_QUEUE),
        vectorStoreServiceLive(env.VECTOR_INDEX),
        embeddingServiceLive.pipe(Layer.provide(embeddingModelLive)),
        chunkingServiceLive,
        languageModelLive,
      );

      return retrievalServiceLive.pipe(
        Layer.provideMerge(adapterServices),
        Layer.provide(
          ConfigProvider.layer(
            ConfigProvider.fromEnv({
              env: { OPENAI_API_KEY: env.OPENAI_API_KEY },
            }),
          ),
        ),
      );
    }),
  ).pipe(Layer.provide(workerEnvironmentLive));
}

export function ragApiLayer() {
  return HttpApiBuilder.layer(ragApi).pipe(
    Layer.provide(documentsGroupLayer),
    Layer.provide(chatGroupLayer),
    Layer.provide(documentServiceLive),
    Layer.provide(chatServiceLive),
    Layer.provide(servicesLayer()),
  );
}
