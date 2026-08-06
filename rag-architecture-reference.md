# Chat-with-PDF App: Architecture Reference

This document is the authoritative architecture spec for a course application that teaches Retrieval-Augmented Generation (RAG). Students build a "chat with your PDF" app. The audience is already fluent in Effect (the TypeScript library); the course teaches RAG, and Effect is the assumed substrate throughout. All code is Effect-native from the first lesson. There is no plain async/await version and no later "refactor to Effect" phase.

Students begin from a starter repo that contains the complete UI (routes, components, styling) already wired up. Course lessons focus exclusively on the RAG pipeline, data layer, and server logic, never on building UI.

That describes the finished product. This repo is where that starter is being built, so parts of this document are still a target rather than a description. Read **"Current state of the repo"**, **"Known gaps"**, and **"Local development"** near the end before starting work: they say what actually exists today and name the one thing most likely to waste your time (the API returns 500 under `pnpm dev`).

## Tech stack

- **Framework**: TanStack Start (full-stack React), TypeScript throughout
- **Deployment**: Cloudflare Workers, provisioned as infrastructure-as-code with Alchemy
- **Effect**: core orchestration for all server logic (services, Layers, tagged errors, Schema, Stream, retry Schedules, interruption). Effect v4.
- **HTTP layer**: Effect `HttpApi` (`effect/unstable/httpapi`), served through one TanStack catch-all route
- **Client state**: Effect Atom for async results, streamed answers, and cancellation. Two packages, and the split trips people up: `Atom`, `AtomHttpApi`, and `AsyncResult` come from `effect/unstable/reactivity` (part of `effect` itself), while the React bindings (`RegistryProvider`, `useAtomValue`, `useAtomSet`) come from `@effect/atom-react`. There is no `@effect-atom/atom-react` package.
- **Forms**: React Hook Form with Effect Schema, bridged by `Schema.toStandardSchemaV1` plus `standardSchemaResolver` from `@hookform/resolvers/standard-schema`. No Effect-specific adapter is needed, because Effect Schema implements Standard Schema v1.
- **RAG helpers**: LangChain TypeScript packages, used strictly as thin I/O adapters (see "Division of responsibilities")
- **PDF parsing**: pdf.js (`pdfjs-dist`) **in the browser**. The client extracts per-page text before upload, so parsing never consumes Worker CPU time.
- **Database ORM**: Drizzle with the D1 adapter
- **Embeddings + chat model**: OpenAI API (students bring their own API key; listed in course prerequisites). The two arrive by different routes: embeddings through LangChain's `OpenAIEmbeddings`, chat completions through Effect's own AI layer, `LanguageModel` from `effect/unstable/ai` with the `OpenAiLanguageModel` provider from `@effect/ai-openai`. No LangChain chat client is used.
- **UI components**: shadcn (style `base-vega`, built on `@base-ui/react`) for Button and Attachment; `react-aria-components` for `DropZone` and `FileTrigger`; `lucide-react` for icons. The chat page uses the AI Elements prompt input plus the shadcn AI message blocks (`ui/message.tsx`, `ui/bubble.tsx`, `ui/marker.tsx`, `ui/message-scroller.tsx`), all present in the repo.
- **Dev tooling**: `agentation`, a dev-only annotation toolbar for sending UI feedback to a coding agent. Never present in a production build (see "Local development").

## Cloudflare resources (all free tier)

| Resource                  | Role                                                                                                              |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Worker                    | Hosts the TanStack Start app: routes, the HTTP API, and the queue consumer (`queue()` export alongside `fetch()`) |
| R2 bucket                 | Stores the client-extracted page text (JSON) for each document                                                    |
| Queue + dead letter queue | Ingest jobs (async document processing)                                                                           |
| Vectorize index           | Stores embedding vectors + chunk text + metadata                                                                  |
| D1 database               | Documents table (job status, metadata), accessed via Drizzle                                                      |
| Secret                    | OpenAI API key                                                                                                    |

Every resource maps one-to-one to an architectural concept. All are declared in a single Alchemy TypeScript file, including D1 migrations.

## Code layout

```
src/server/
  api.ts                    HttpApi root (ragApi)
  layer.ts                  composition root, built from the Worker env
  web-handler.ts            HttpRouter.toWebHandler
  env.ts                    setWorkerEnv / workerEnv
  embedding-config.ts       model and dimensions, imported by alchemy.run.ts too
  adapters/                 one file per external system
    chunking-service.ts
    embedding-service.ts
    vector-store-service.ts
    storage-service.ts
    queue-service.ts
    chat-completion-service.ts
  document/                 the document domain
    endpoints.ts            HttpApiGroup + endpoint definitions
    endpoint-handlers.ts    HttpApiBuilder handlers
    schemas.ts              wire payloads and responses
    errors.ts               errors that cross the wire
    repo.ts                 D1 access via Drizzle
    service.ts              ingest orchestration
    table.ts                Drizzle table definition
  chat/                     the chat domain, same shape as document/
    endpoints.ts            POST /api/chat, SSE success schema
    endpoint-handlers.ts
    schemas.ts              payload plus the streamed answer events
    errors.ts               the five wire errors
    prompt.ts               grounded prompt and the no-context answer
    service.ts              embed, retrieve, prompt, stream
  ingestion/
    config.ts               shared pipeline, lease, and retry constants
    consumer.ts             queue handler
src/server.ts               Worker entry: fetch + queue
src/routes/api/$.ts         mounts the web handler
```

Client:

```
src/atoms/
  api.ts                    RagApiAtom: AtomHttpApi.Service over ragApi
  document.ts               ingest mutation atom, status polling atom family
  chat.ts                   answerAtom: one streamed answer per turn
src/providers/
  atom-registry-provider.tsx  wraps <Outlet /> in __root.tsx
src/schema/
  upload-schema.ts          the File field schema, shared by RHF and the panel
src/lib/pdf/
  extract-pdf-pages.ts      browser text extraction, lazily loaded
src/components/
  upload/upload-panel.tsx   presentational. Takes UploadPanelState, renders it
  upload/upload-form.tsx    the container: RHF + pdf.js + atoms
  chat/chat-turn.tsx        presentational. Takes AnswerState, renders it
  chat/chat-composer.tsx    presentational. Takes ChatComposerState, plus all copy
  chat/answer-state.ts      atom AsyncResult -> AnswerState, the only translation
  ai-elements/prompt-input.tsx  the composer's textarea, footer, and submit button
  ui/button.tsx             shadcn
  ui/attachment.tsx         shadcn, the selected-file card
  ui/message.tsx            shadcn AI blocks, used by the chat thread
  ui/bubble.tsx
  ui/marker.tsx
  ui/message-scroller.tsx   autoscrolling viewport for the thread
  ui/input-group.tsx        ui/input.tsx, ui/textarea.tsx
  navigation-progress.tsx   route transition bar
  dev/agentation-dev.tsx    dev-only toolbar wrapper
  dev/agentation-stub.ts    build-time replacement, see vite.config.ts
src/assets/pdf-file-icon.svg
src/routes/
  index.tsx                 the upload page
  chat.$docId.tsx           the chat page
```

Presentational component and container are deliberately separate, on both pages. `UploadPanel` and `ChatTurn` and `ChatComposer` have no logic: each takes a discriminated union of states and renders it, with every handler optional. It keeps each state machine readable in one place instead of scattered through effects, and it makes every state renderable with no API behind it. A temporary `/states` gallery used to do exactly that for the 24 upload states; it has been deleted.

Two Layer construction conventions, chosen by whether the service needs a Worker binding:

- Binding-backed services are built by a factory that takes the binding: `storageServiceLive(bucket)`, `queueServiceLive(queue)`, `vectorStoreServiceLive(index)`, `documentRepoLayer(db)`. Bindings only exist at request time, so these Layers cannot be module-level constants.
- Services with no binding are exported as Layer values: `embeddingServiceLive` (which reads the key through `Config.redacted`), `chunkingServiceLive`, and `documentServiceLive`.

Service tags are namespaced under `rag/`, for example `Context.Service<...>()("rag/EmbeddingService")`.

## HTTP API surface

Endpoints are defined with Effect's `HttpApi`, not with TanStack server functions. A single `HttpApi` root named `ragApi` composes one `HttpApiGroup` per domain. Each group carries its own path prefix, and the whole API is served through one TanStack catch-all route at `src/routes/api/$.ts`.

`documents` group, prefix `/api/documents`:

| Endpoint            | Method and path | Request                                                                                 | Success                                          | Errors                                                         |
| ------------------- | --------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------- |
| `ingestDocument`    | `POST /`        | required `Idempotency-Key` UUID v4 header, plus `{ fileName, pages: [{ page, text }] }` | `202 { docId }`                                  | `IdempotencyConflictError` (409), `IngestRetryableError` (503) |
| `getDocumentStatus` | `GET /:docId`   | path param `docId`                                                                      | `{ docId, fileName, status, chunkCount, error }` | `DocumentNotFoundError` (404), `DocumentDbError` (500)         |

`chat` group, prefix `/api/chat`:

| Endpoint      | Method and path | Request              | Success                                    | Errors                                                                                                                                                       |
| ------------- | --------------- | -------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `askQuestion` | `POST /`        | `{ docId, question }` | SSE stream of `token` and `sources` events | `ChatDocumentNotFoundError` (404), `DocumentNotReadyError` (409), `DocumentIndexingFailedError` (409), `ChatRateLimitedError` (429), `ChatUnavailableError` (503) |

The success schema is `HttpApiSchema.StreamSse`, whose `error` field carries only `ChatRateLimitedError` and `ChatUnavailableError`. Those two are declared twice on purpose: they are the only failures that can arrive after the first byte is written, so they exist both as ordinary HTTP responses and as an in-stream failure event. The three document checks all settle before any token, so they can only ever be a status code. `question` is `Schema.Trim` with a 1,000 character ceiling, which mirrors `MAX_QUESTION_LENGTH` on the page; the client check is a courtesy, this one counts.

Two distinct error families, and the split matters:

- Errors that cross the wire are `Schema.TaggedErrorClass` carrying an `httpApiStatus` annotation and a default user-facing `message`, so status code and copy live with the error definition. These are in `document/errors.ts` and `chat/errors.ts`.
- Errors inside adapters are `Data.TaggedError` and are server-internal. They carry raw diagnostic detail and never reach a client. Handlers map them onto the wire errors above.

## Division of responsibilities: LangChain vs Effect

The governing principle: **LangChain is a toolbox of I/O adapters below the waterline; Effect owns everything above it** (composition, error handling, retries, concurrency, streaming, DI, config, validation).

LangChain components used (and the only ones used):

- `RecursiveCharacterTextSplitter` from `@langchain/textsplitters` for chunking. Defaults: `chunkSize: 1000`, `chunkOverlap: 200` (characters).
- `Document` from `@langchain/core`, only as the splitter's input/output type, so chunks inherit their page metadata.
- `OpenAIEmbeddings` from `@langchain/openai` as the embeddings client. Set `maxRetries: 0` so Effect owns the retry policy.

Explicitly NOT used from LangChain:

- **`ChatOpenAI`.** Chat completions go through Effect's own AI layer instead: `LanguageModel.streamText` from `effect/unstable/ai`, provided by `OpenAiLanguageModel.layer` from `@effect/ai-openai`. It already returns an Effect `Stream`, so nothing needs lifting from an AsyncIterable, and its `AiError` carries a `reason._tag` that the chat service reads to tell a rate limit from everything else.

- LCEL, Runnables, and `.pipe()` chains. Effect is the sole composition layer.
- `ChatPromptTemplate`. Prompts are plain functions returning template-literal strings.
- `asRetriever()`. Vectorize similarity search is called directly inside an Effect service.
- **PDF loaders** (`WebPDFLoader`, `PDFLoader`). Parsing happens in the browser with pdf.js, so no server-side loader is needed.
- **`CloudflareVectorizeStore`** (`@langchain/cloudflare`). The native `Vectorize` binding is already a clean API, and the adapter hides two things the course must show: the stored metadata shape, and the fact that Vectorize mutations are **asynchronous** (`upsert()` returns a `mutationId`, not a completed write).

Boundary discipline: every LangChain promise is wrapped with `Effect.tryPromise` into a service method with a tagged error (`Data.TaggedError`), plus `Effect.retry` (exponential backoff, 2 to 3 attempts max) and an Effect-owned deadline (`Effect.timeout` or `Effect.timeoutOrElse`). Resilience features inside LangChain clients are disabled so Effect's `Schedule` is the single visible source of truth for retries.

Effect services:

- `ChunkingService` (`adapters/chunking-service.ts`): chunk page text into overlapping chunks via the splitter. `chunkPages(pages)` returns `{ text, page }` chunks.
- `EmbeddingService` (`adapters/embedding-service.ts`): text to vectors. Owns the model, dimensions, batching, per-operation deadlines, retry policy, and retryable-error classification. Knows nothing about Vectorize or `docId`.
- `VectorStoreService` (`adapters/vector-store-service.ts`): vectors to Vectorize through the native binding. `indexChunks(records)` upserts and returns the `mutationId`; `retrieveChunks(docId, queryVector, topK)` runs a `docId`-filtered similarity search. Knows nothing about OpenAI.
- `ChatCompletionService` (`adapters/chat-completion-service.ts`): streamed chat completions. `streamAnswer(messages)` returns `Stream<string, AiError>`, keeping only the `text-delta` parts. The model is pinned in `layer.ts` as a dated snapshot, `gpt-5.4-mini-2026-03-17`, with `store: false` so the Responses API does not retain the reader's document.
- `ChatService` (`chat/service.ts`): the chat flow itself. Checks the document is ready, embeds the question, retrieves, builds the prompt, and returns the answer stream.
- `DocumentRepo` (`document/repo.ts`): D1 access via Drizzle.
- `StorageService` (`adapters/storage-service.ts`): R2. `putJsonIfAbsent` uses a conditional create and stores the request hash as custom metadata. If the object already exists, the method accepts it only when the stored hash matches. `getJson` returns `unknown` on purpose, so the caller is forced to re-validate with a Schema. A missing object surfaces as `StorageObjectNotFoundError` rather than a null return.
- `QueueService` (`adapters/queue-service.ts`): enqueue ingest jobs.

Embedding and vector storage are deliberately **two** services, not one. It makes the central RAG transformation (text to vector to store) visible in the code, and it keeps the retry boundary aligned with the failure boundary: a Vectorize failure must not force a re-embed that OpenAI would charge for again.

Config via Effect `Config` (OpenAI key); request payload validation via Effect `Schema`.

### Batching lives in Effect, not in LangChain

`OpenAIEmbeddings` will batch internally, but `EmbeddingService` does it explicitly instead: `embedChunks` splits the chunk list with `Array.chunksOf` at `EMBEDDING_BATCH_SIZE` and runs the batches through `Effect.forEach` with bounded concurrency. The retry policy is applied to each batch, not to the whole document.

This is the same principle as the two-service split above, applied one level down. A `429` on batch 7 re-sends batch 7 only. Letting LangChain batch would put the retry boundary around the entire document and re-embed, and re-pay for, every batch that had already succeeded.

## Data model (D1, via Drizzle)

Single table:

```sql
CREATE TABLE documents (
  id TEXT PRIMARY KEY,                 -- docId (UUID)
  idempotency_key TEXT NOT NULL UNIQUE,
  request_hash TEXT NOT NULL,          -- SHA-256 of the normalized request body
  r2_key TEXT NOT NULL,
  filename TEXT NOT NULL,
  pipeline_version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending',
  processing_token TEXT,
  lease_expires_at INTEGER,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  chunk_count INTEGER,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
  CHECK (attempt_count >= 0),
  CHECK (
    (status = 'processing' AND processing_token IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR
    (status <> 'processing' AND processing_token IS NULL AND lease_expires_at IS NULL)
  )
);
```

Columns are snake_case; the wire format is camelCase (`fileName`, `chunkCount`). Drizzle maps between the two, so the column naming never leaks into a Schema.

The producer reserves a row with a unique `idempotency_key`. If the key already exists, it compares `request_hash`. The same key and body reuse the existing `docId`; the same key with a different body returns 409.

The normal state path is `pending -> processing -> ready | failed`. A retryable processing error returns the row to `pending`. A consumer claims a pending row with one conditional update. It can also reclaim a processing row after its lease expires. Each claim receives a new `processing_token`; only that token can mark the row ready, failed, or pending again. This fencing check prevents an older worker from completing a row after another worker has taken over.

## Flow 1: Ingestion (async, queue-backed)

1. **Browser** (`/` route): user selects a PDF, **pdf.js extracts text per page in the browser**, user clicks **Embed**. A corrupt or unreadable PDF therefore fails instantly in the UI, before any upload. The browser creates one UUID v4 idempotency key for that upload intent and keeps it with the parsed payload. Network retries, 503 retries, and retries after an unclear response must reuse that key. Choosing a different file creates a new key.
2. **Producer handler** (`POST /api/documents`): receives the required `Idempotency-Key` header and JSON `{ fileName, pages: [{ page, text }] }`. It hashes the normalized body, then reserves a D1 row first with status `pending`. A conflicting key returns 409. An existing processing, ready, or failed reservation returns its original `docId`. A pending reservation, or a processing reservation with an expired lease, continues the remaining steps: conditionally create the R2 object, then send `{ docId }` to the Cloudflare Queue. D1 is the source of truth for the R2 key, request hash, and pipeline version; the queue message carries only the stable document identity. The R2 object stores the request hash as metadata, so concurrent request retries accept the same object and reject different content. The extracted text never goes into the queue message. D1 points to the R2 payload.

   The handler returns `202 { docId }` only after D1, R2, and the queue send have completed. If R2 or the queue send fails, it returns 503 and asks the browser to retry with the same key. That retry resumes the pending reservation. If the first queue send succeeded but its result was unclear, another send is safe because the consumer is idempotent.

3. **Queue** buffers the job and delivers it to the consumer, with automatic retries and a dead letter queue for exhausted messages.
4. **Consumer** (queue handler on the same Worker), per message: decode `{ docId }` through its Schema, claim the job in D1 with a processing token and lease, and use the R2 key and pipeline version returned by that claim. It fetches page JSON from R2 and re-validates it, chunks (`ChunkingService`), embeds chunk texts (`EmbeddingService`), builds records with **deterministic vector IDs** `${docId}-${chunkIndex}` and metadata `{ docId, page, text }`, then upserts (`VectorStoreService`). Before setting `ready`, ingestion waits for the asynchronous Vectorize mutation to become searchable. The final D1 update includes the processing token, so only the current lease owner can set `ready`. Duplicate messages for a terminal row complete without doing work. A duplicate that finds an active lease retries after the lease expires.

   A classified retryable pipeline error releases the row to `pending` and asks the queue to retry with bounded backoff. The durable `attempt_count` caps whole-job attempts even when several duplicate queue messages exist. The Cloudflare delivery budget is larger than this processing cap, so lease waits and infrastructure failures do not spend the OpenAI cost budget. Each processing attempt also has an outer deadline shorter than its lease. A non-retryable error, or the final allowed attempt, stores a public failure message and sets `failed`. If a worker crashes or a D1 operation fails before it can release the row, the processing lease eventually expires and a queue redelivery can reclaim it.

5. **Browser** polls `GET /api/documents/:docId` (reads D1) every 2 seconds or so, showing pending, processing, ready. On `ready` it navigates to `/chat/$docId`. On `failed` it shows the error and offers re-embed.

This design has no scheduled reconciler. If a browser abandons the request after D1 reservation but before receiving 202, a pending row can remain. Reusing the idempotency key repairs it. The row cannot become ready and cannot create embedding cost unless a queue message exists. This limited stale-row case is the accepted tradeoff for avoiding a cron-triggered outbox dispatcher. Retrying a document that has already reached `failed` is a new upload intent and must use a new idempotency key.

Retry ownership rule: Effect retries transient, in-flight failures (for example an OpenAI 429) _within_ one job attempt; the queue retries the _whole job_ (crash, or exhausted Effect retries). Effect retry counts stay modest (2 to 3) so broken jobs fail fast and escalate to the queue layer.

Important conceptual note: the PDF is never sent to OpenAI. OpenAI's embeddings endpoint accepts text strings. Parsing happens in the browser and chunking on the server, so only chunk texts are sent for embedding. The PDF file itself never leaves the user's machine; only its extracted text is uploaded.

## Flow 2: Chat (synchronous, streamed)

1. **Browser** (`/chat/$docId`): user types a question into the prompt input.
2. **Chat handler** (`POST /api/chat`, body `{ docId, question }`):
   - Embed the question with `EmbeddingService.embedQuery`, using the **same embedding model and dimensions** as index time.
   - `VectorStoreService.retrieveChunks`: similarity search in Vectorize with the resulting query vector, top-k (default k=4), **filtered by `docId` metadata**. Namespacing is mandatory; it prevents cross-document pollution in a multi-user deployment. Splitting these two steps is the point: students see that the raw question text is never sent to Vectorize, only its vector is.
   - Build the prompt with a plain function (`chat/prompt.ts`): retrieved chunk texts as context, each labelled with its page, plus the question, instructing the model to answer only from context. Retrieving nothing short-circuits: the service returns the fixed `noContextAnswer` rather than paying for a call that can only say the same thing.
   - Call `ChatCompletionService` and stream the tokens back as SSE. Two event shapes go over the wire: `{ type: "token", text }` many times, then `{ type: "sources", pages }` once at the end. The sources event is always sent, even when the page list is empty, so the client has one shape to handle rather than two.
3. **Browser**: one Effect Atom per turn consumes the stream, `Stream.scan` folds the events into a running answer, and the shadcn message components render it. Cancellation: the stop button writes `Atom.Interrupt` to that turn's atom, which kills the fiber reading the stream, drops the connection, and ends the Worker's work with it. Unmount cleanup is automatic.

No queue involvement in the chat flow. There is no conversation memory: each question is answered on its own, and earlier turns are never sent back to the model.

## UX / Routes

- `/` is the upload page: dropzone wired into React Hook Form, client-side pdf.js text extraction with its own progress state, an **Embed** button, then job progress states (pending, processing, ready, failed with error) and a redirect to chat. Validation runs on both the client and the server, because client-supplied data is never trusted.
- `/chat/$docId` is the conversation page: AI Elements prompt input at the bottom, shadcn AI message and bubble blocks for the Q&A thread, streamed token rendering, and a stop control for in-flight answers. See "The chat page in detail".
- Route param `$docId` is the namespace key for retrieval.

All UI exists in the starter repo; lessons only touch the HTTP API, services, schemas, and pipeline code.

## The upload page in detail

### Who owns what

React Hook Form owns a single field, `file`, plus its validation and the field error slot under the dropzone. It does **not** own extraction progress, the upload request, or job polling. Those are not form state: extraction is local component state driven by pdf.js, and the request and polling go through Effect Atom.

### Validation, in two layers that cannot be merged

Checks on the `File` itself live in `src/schema/upload-schema.ts` as Effect Schema filters, so they run before the file is ever opened: wrong type, empty file, over 50 MB, and no file at all. Each filter carries its own message, and that message is the exact copy the user sees.

Anything that needs the PDF parsed cannot live there and belongs to extraction instead: password protected, damaged, no text layer, reader failed to start.

The "more than one file" check is a third case. `FileTrigger` defaults `allowsMultiple` to false, so the file picker can never return more than one. `DropZone` has no equivalent, so `onDrop` counts `event.items` itself. Dropping is the only way to reach that error.

**There is deliberately no page count check.** Size is the limit a user understands, and it is the one that bounds the request body. But size does not bound the work: a small text-heavy PDF can produce more chunks, and more embedding spend, than a large scanned one. See "Known gaps".

### Failure detection that is not obvious

- **No text layer.** pdf.js raises nothing. `getTextContent()` resolves normally with an empty `items` array, because a page of images is a valid page. This is our own check on the extracted result, not a caught error, and it is the failure most likely to be hit in real use.
- **Network vs server failure.** The distinction is structural, not a guess. A server that answers produces a decoded wire error with a status; a request that never lands makes `fetch` itself reject and arrives as a **defect**, not in the atom's typed error channel. So `Cause.findErrorOption` returning `None` is how the client knows nothing answered.
- **Invalid drag.** When `getDropOperation` returns `cancel`, React Aria never marks the zone as a drop target, so there is no hook to show a message during the drag. Dragging a non-PDF shows nothing but the browser's own no-drop cursor. This is accepted, not a bug.

### Button and message rules

- **Embed is never disabled as a validation gate.** Pressing it with no file produces "Please upload a PDF file" in the field slot. A dead control that explains nothing is worse than a message. Embed _is_ disabled while work is genuinely in flight: during extraction, during upload, and during an active job.
- Both ingest failures share one message, `Embedding failed. Please try again.`, defined once as `ingestFailedMessage` in `document/errors.ts`. The user cannot act differently on a 409 than on a 503, and the idempotency key is an implementation detail they never see. The tags and status codes still tell them apart on the wire, which is the only place the difference matters.
- Failure reasons render inside the Attachment description, not in a separate line, so the error state is never signalled by colour alone. That description needs `overflow-visible whitespace-normal text-clip` to undo the component's default `truncate`, which is right for a meta line and wrong for a sentence.
- User-facing copy carries no infrastructure vocabulary. No "queued", no "worker", no "upload key", no "chunking".

### Client-side idempotency

The browser mints one UUID v4 when a document finishes extracting and holds it in a ref across retries. Resending the same body with the same key is what makes "Try again" safe; a fresh key would create a second document. The key resets only when the file does.

### Polling is a Stream, not an interval

`documentStatusAtom` is an `Atom.family` keyed by `docId`, built from a stream:

```ts
Stream.fromEffect(fetchStatus).pipe(
  Stream.forever,
  Stream.schedule(Schedule.spaced("2 seconds")),
  Stream.takeUntil((status) => isTerminalStatus(status.status)),
);
```

It ends itself on `ready` or `failed`, and unmounting or switching documents interrupts the fiber, so there is no interval to tear down. Note `Stream.repeatEffect` does not exist in Effect v4; `Stream.fromEffect` plus `Stream.forever` is the equivalent.

## The chat page in detail

### Who owns what

The page holds only `{ id, question }` per turn. No answer text is ever copied into React state: each turn's answer lives in its own atom for the life of the page, and each turn subscribes to its own, so a token re-renders one turn rather than the whole thread.

### One atom per turn

`answerAtom` is an `Atom.family` keyed by turn id, over `runtime.fn`:

```ts
export const answerAtom = Atom.family((turnId: string) =>
  RagApiAtom.runtime.fn((payload: AskQuestionPayload) => /* the SSE stream */),
);
```

The key is never used inside the factory. It exists so that each turn gets a distinct atom object, and therefore its own stored value. A single shared atom would hold one answer at a time, which breaks in two ways: finished answers would have to be copied into state before the next question, and `Atom.fn` re-reads as `AsyncResult.waitingFrom(previous)`, so a new turn would briefly display the previous answer's text.

`fn` rather than `atom`, for two reasons: the question does not exist when the atom is created, and only a `Writable` accepts `Atom.Interrupt`, which is what stop sends.

The page generates the next turn's id one step early and mounts its atom with `useAtomSet` before anything is written to it. An atom written to while nothing holds it is scheduled for removal as soon as it is created, so the ordering is deliberate.

### The one translation, and its exhaustiveness

`answer-state.ts` is the only place that turns an atom value into UI state. `AsyncResult` distinguishes shapes, not meanings: it has three of them where the UI has five. Streaming and complete are both `Success`, differing only by the `waiting` flag; stopped and failed are both `Failure`, differing by whether the cause holds an interrupt. A stopped answer keeps its text because the failure carries the last success along in `previousSuccess`.

Every error tag is handled by name, all nine of them, ending with `onDefect` rather than a catch-all `onFailure`. That is what makes `exhaustive()` refuse to compile when an error is added to the chat endpoint. A catch-all would silently absorb it into the generic message.

### Composer rules

- The box is locked while an answer is in flight, both during retrieval and while tokens arrive, so a second question cannot be started on top of the first. It reopens on complete, stopped, or failed.
- Stop is only offered once tokens are arriving. During retrieval the submit button is disabled, so there is currently no way to abandon a slow search.
- Send is never disabled as a validation gate, matching the upload page. Pressing it empty produces a message.
- Every message the composer can show lives in `composerMessages`, next to the component that shows it.

### A question that produced nothing is taken back

If an answer fails before its first token, the reader learned nothing, so the page treats it as never asked: the turn disappears from the thread and its text returns to the box with the reason underneath, one press from retrying. A failure that arrives mid-answer keeps its partial text in the thread instead, because the reader saw it.

The distinction rides on `AnswerState.error.text` being present or absent. The recovery itself is derived during render, and the turn leaves state in the event handlers for editing and sending. It is deliberately not a `useEffect`: effects run after paint, so the failed turn would be visible in the thread for a frame before jumping into the box.

### What the page does not do

The thread is display only. It is not persisted, so a reload empties it, and it is never sent back to the model. The `sources` event is collected into the atom's value and currently rendered nowhere.

## Embedding parameters

| Setting                | Value                                                               |
| ---------------------- | ------------------------------------------------------------------- |
| Model                  | `text-embedding-3-small`                                            |
| Dimensions             | 512                                                                 |
| Batch size             | 100 chunks per request                                              |
| Batch concurrency      | 2                                                                   |
| `embedChunks` deadline | 30 seconds per batch                                                |
| `embedQuery` deadline  | 10 seconds                                                          |
| Retry                  | 2 retries after the first attempt, exponential from 500ms, jittered |

- `dimensions: 512` fits comfortably in Vectorize's free tier (5M stored dimensions is roughly 3,200 vectors at 1536 dims versus roughly 9,700 at 512), which assumes documents in the 20 to 50 page range. Nothing currently enforces that; see "Known gaps". This is also a teaching moment on the dimension and quality tradeoff.
- The index-time and query-time embedding model and dimensions MUST match. Changing models requires re-embedding the corpus.

## Constraints and conventions

- Pin the fast-moving package versions in the starter repo. Current pins: `@langchain/core` 1.2.4, `@langchain/openai` 1.5.5, `@langchain/textsplitters` 1.0.1, `pdfjs-dist` 6.2.108, `effect` 4.0.0-beta.102, `@effect/atom-react` 4.0.0-beta.102, `@effect/ai-openai` 4.0.0-beta.102, `@effect/platform-node` 4.0.0-beta.102. The chat model itself is pinned the same way, as a dated snapshot rather than a floating alias, so it cannot change under a lesson. Unpinned versions rot lessons. Frontend packages currently on carets and worth pinning before release: `react-aria-components` 1.20.0, `react-hook-form` 7.84.0, `@hookform/resolvers` 5.7.1.
- Upload creation is idempotent. The browser owns one UUID v4 key per upload intent and reuses it until it gets a definite response. D1 owns the key-to-document mapping, R2 uses a conditional create, and duplicate queue messages are expected.
- Vector upserts use deterministic IDs (`${docId}-${chunkIndex}`) for idempotency. Re-ingesting a document therefore overwrites its own vectors, so `VectorStoreService` needs no delete operation.
- Vectorize mutations are asynchronous: `upsert()` returns a `mutationId`, and the vectors are not searchable until the index reports `processedUpToMutation` for it. Ingestion waits for that before marking a document `ready`.
- Every value that crosses a process boundary is re-validated with `Schema`, not trusted: HTTP payloads, queue message bodies, and JSON read back from R2 alike. `StorageService.getJson` returns `unknown` specifically to make this non-optional.
- Errors are logged once, in the lowest-level service that owns the real failure (adapters and `DocumentRepo`), via `Effect.tapError` plus `Effect.logError` plus `Effect.annotateLogs`. Higher layers that only re-wrap errors never log again. Where a service retries internally, the log belongs at the operation level, after retries are exhausted, not inside the retried unit.
- Retries are classified, not blanket. Adapter errors carry a `retryable` flag, set at construction, where the raw SDK error is still in scope. Classification reads the HTTP status and the provider error code:
  - No status at all means no response arrived, so it retries.
  - `408`, `409`, `429`, and any `5xx` retry.
  - Everything else fails immediately, so a `401` never burns three attempts.
  - Billing and quota codes (`insufficient_quota`, `credit_balance_exhausted`, and the organization and project spend and usage limit codes) never retry, even though they arrive as a `429`, because they will not clear inside one job.

  `Effect.retry` reads the flag through its `while` predicate. The ingestion consumer reads the same flag to choose between a queue retry and a `failed` status.

- Every vector stores its chunk text and metadata alongside the embedding, so retrieval returns usable context without a second lookup.
- Chat is grounded: the prompt instructs the model to answer only from retrieved context.
- Effect code is idiomatic but deliberately unremarkable. RAG concepts carry the narrative; Effect machinery never becomes the lesson.

## Local development

### The API does not work under `pnpm dev`

`pnpm dev` runs plain `vite dev`, which serves the routes and renders the UI, but **every `/api/*` request returns 500**:

```
TypeError: Cannot read properties of undefined (reading 'DB')
    at servicesLayer (src/server/layer.ts)
    at ragApiLayer (src/server/layer.ts)
    at webHandler (src/server/web-handler.ts)
```

`servicesLayer()` reads bindings from `workerEnv()`, and `setWorkerEnv(env)` is only ever called from the Worker entry's `fetch` and `queue` in `src/server.ts`. Plain Vite never routes through that entry, so there are no D1, R2, Queue, or Vectorize bindings and `env` is `undefined`.

This is not a bug in the client. Exercising a real upload end to end needs a binding-aware dev command (Alchemy or Wrangler), or a dev-only fallback that populates `workerEnv()` with local emulations. **Nothing past the Embed press has been verified against a live server, and that now includes the whole chat flow: retrieval, streaming, and stop.**

### Two build hazards already solved, do not undo them

1. **pdf.js must stay out of the server bundle.** It reaches for DOM globals (`DOMMatrix`) at import time, so a static `import` breaks SSR on every homepage request. `extract-pdf-pages.ts` loads it with a cached dynamic `import()` on first use instead. The server bundle then carries only the worker URL string, about 0.22 kB.
2. **Agentation must stay out of the production bundle.** The `import.meta.env.DEV` guard stops it rendering, but Rollup still emitted its dynamic import as a 422 kB client chunk. `vite.config.ts` aliases the package to `src/components/dev/agentation-stub.ts` when `command === "build"`. Verify with `grep -rl agentation dist/client` after a build: only the stub filename should appear.

### Verification commands

`pnpm typecheck` and `pnpm build` both pass. There are no tests yet.

## Current state of the repo

Built, typechecking, and building:

- The whole server side: adapters, document domain, chat domain, repo, ingest service, queue consumer, HTTP API.
- The upload page end to end on the client: dropzone, validation, extraction, submit, polling, and every error state.
- The chat page end to end on the client: per-turn atoms over the SSE endpoint, streamed rendering, real interruption on stop, every error mapped to copy, and the composer locked while an answer is in flight.

Not built:

- Any test at all. This is the largest gap in the repo.
- A document list on the homepage. The spec once mentioned it, but there is **no list endpoint** in the `documents` group, so it would need a new endpoint and repo method first.
- Anything that renders the `sources` pages the server already streams.

Deleted since an earlier draft: the temporary `/states` gallery route.

## Known gaps

1. **Nothing has run against a live server.** Typecheck and build pass, but `pnpm dev` cannot serve `/api/*` at all, so both flows are unverified past the point where they leave the browser. See "Local development".
2. **No page or chunk ceiling anywhere.** The client checks file size only, by decision. Nothing on the server bounds pages or chunks, so a small text-dense PDF can blow through the Vectorize free tier and the OpenAI budget that "20 to 50 pages" assumes. The enforcement point should be server-side, in the consumer or the producer.
3. **Polling never gives up.** If a job sticks in `processing`, the client polls forever. There is no attempt cap and no wire error for it, and no UI state for a job that is taking too long.
4. **No rate limiting of our own on `POST /api/chat`.** `ChatRateLimitedError` reports OpenAI's limit, not ours. The endpoint is public and each call costs an embedding plus a completion.
5. **A slow retrieval cannot be abandoned.** Stop only appears once tokens are arriving, so the seconds spent embedding and searching are not interruptible from the UI.
6. **The chat thread is not persisted.** A reload empties it. That is a consequence of conversation memory being out of scope, but a reader will read it as data loss.

## Explicitly out of scope (reserved for a future advanced course)

- Query transformation strategies (Rewrite-Retrieve-Read, multi-query, RAG-Fusion, HyDE)
- Query routing (logical and semantic) and query construction (self-query, text-to-SQL)
- Indexing optimizations (MultiVectorRetriever, RAPTOR, ColBERT)
- Hybrid (keyword plus vector) search, reranking
- Conversation memory and multi-turn history
- Background notification mechanisms beyond polling (WebSockets, Durable Objects)
