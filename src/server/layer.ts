import { Config, ConfigProvider, Layer } from "effect";
import { HttpApiBuilder } from "effect/unstable/httpapi";
import { FetchHttpClient } from "effect/unstable/http";
import {
  OpenAiClient,
  OpenAiEmbeddingModel,
  OpenAiLanguageModel,
} from "@effect/ai-openai";

import { chatCompletionServiceLive } from "./adapters/chat-completion-service";
import { embeddingServiceLive } from "./adapters/embedding-service";
import { chunkingServiceLive } from "./adapters/chunking-service";
import { queueServiceLive } from "./adapters/queue-service";
import { storageServiceLive } from "./adapters/storage-service";
import { vectorStoreServiceLive } from "./adapters/vector-store-service";
import { retrievalServiceLive } from "./retrieval/service";
import { ragApi } from "./api";
import { chatGroupLayer } from "./chat/endpoint-handlers";
import { chatServiceLive } from "./chat/service";
import { documentsGroupLayer } from "./document/endpoint-handlers";
import { documentRepoLayer } from "./document/repo";
import { documentServiceLive } from "./document/service";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL } from "./embedding-config";
import { workerEnv } from "./env";

// A dated snapshot rather than a floating alias, so the model cannot change
// under a lesson. Reasoning effort defaults to none on this model, which is
// what grounded extraction wants.
const CHAT_MODEL = "gpt-5.4-mini-2026-03-17";

// One client for both models: one API key, one HTTP client, one place where a
// base URL or a header would be set.
const openAiClientLive = OpenAiClient.layerConfig({
  apiKey: Config.redacted("OPENAI_API_KEY"),
}).pipe(Layer.provide(FetchHttpClient.layer));

// The Responses API retains request and response data by default. These are
// documents a reader uploaded, so it is turned off rather than inherited.
const languageModelLive = OpenAiLanguageModel.layer({
  model: CHAT_MODEL,
  config: { store: false },
}).pipe(Layer.provide(openAiClientLive));

const embeddingModelLive = OpenAiEmbeddingModel.layer({
  model: EMBEDDING_MODEL,
  config: { dimensions: EMBEDDING_DIMENSIONS, encoding_format: "float" },
}).pipe(Layer.provide(openAiClientLive));

// Every adapter built from the Worker bindings
export function servicesLayer() {
  const env = workerEnv();

  const adapterServices = Layer.mergeAll(
    documentRepoLayer(env.DB),
    storageServiceLive(env.PAGE_TEXT),
    queueServiceLive(env.INGEST_QUEUE),
    vectorStoreServiceLive(env.VECTOR_INDEX),
    embeddingServiceLive.pipe(Layer.provide(embeddingModelLive)),
    chunkingServiceLive,
    chatCompletionServiceLive.pipe(Layer.provide(languageModelLive)),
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
