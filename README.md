# effect-agentic-rag

Upload a PDF, then ask questions about it. Answers come from the pages of that PDF, and each answer says which pages it was based on.

The app is a TanStack Start app deployed as a Cloudflare Worker with Alchemy, written with Effect from the browser down to the queue consumer.

Retrieval is agentic rather than a single lookup. The model decides what to search for, reads the passages that come back, and can search again with a sharper query before it writes the answer.

## Tech stack

- Cloudflare D1 (database)
- Cloudflare R2 (object storage)
- Cloudflare Queues (sending and receiving messages)
- Cloudflare Vectorize (vector database)
- Alchemy (infrastructure as TypeScript)
- Effect Atom (state management)
- Effect HTTP API (backend API)
- Effect OpenAI (`@effect/ai-openai`) (talking to OpenAI)
- LangChain (splitting text into chunks)
- pdf.js (reading text out of the PDF in the browser)
- Drizzle ORM (queries against D1)
- shadcn/ui and Tailwind CSS (interface)

## What you need

1. A free [Cloudflare account](https://dash.cloudflare.com/sign-up).
2. An [OpenAI API key](https://platform.openai.com/api-keys).

The app uses OpenAI's embedding model to turn text into vectors and a text generation model to write answers. This is the only part that costs money, and it is minimal. Embedding a short PDF and asking 20 to 30 questions costs a few cents.

## Getting started

Clone the repo and install the packages:

```bash
git clone https://github.com/effective-software/effect-agentic-rag.git
cd effect-agentic-rag
pnpm install
```

Copy the example environment file to `.env`:

```bash
cp .env.example .env
```

Then fill in the three values:

- `OPENAI_API_KEY`
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`

When you [create the Cloudflare API token](https://dash.cloudflare.com/profile/api-tokens), give it these permissions (all account scoped, all **Edit**):

- Workers Scripts
- Workers R2 Storage
- D1
- Queues
- Vectorize

Finally, deploy the app:

```bash
pnpm run deploy
```

Alchemy creates the D1 database, the R2 bucket, the two queues, and the Vectorize index, runs the migrations in `migrations/`, and uploads the Worker. When the deploy finishes you get a URL. Open it and upload a PDF to check that everything works.

## Running it locally

```bash
pnpm dev
```

This starts the app on http://localhost:3000 in a separate dev stage, so it leaves the deployed app alone. D1 and R2 run on your machine, under `.alchemy/local`.

To check types:

```bash
pnpm typecheck
```

## Cleaning up

```bash
pnpm run destroy
```

This deletes the Worker, the D1 database, the R2 bucket, the queues, and the Vectorize index, so nothing is left behind in your Cloudflare account. Run `pnpm run deploy` again whenever you want the app back.

## How it works

### Getting a PDF into the index

1. The browser reads the PDF with pdf.js and pulls the text out page by page, so the file itself never leaves the machine.
2. The pages go to the API. The Worker writes a row in D1, saves the page text in R2, and puts a job on the ingest queue. The upload carries an idempotency key, so pressing upload twice does not start the work twice.
3. The queue consumer takes the job with a short lease, so one document is only processed by one consumer at a time. It splits the page text into chunks of about 1000 characters with 200 characters of overlap, embeds them with `text-embedding-3-small`, and writes them to Vectorize with the document id and page number attached.
4. Failures that are worth retrying come back with a growing delay. The rest go to a dead letter queue, and the document is marked as failed so the interface can say so.

### Answering a question

1. The question, plus the earlier turns of the conversation, becomes a prompt with one tool: `search_document`.
2. The first step has to call that tool. The tool embeds whatever query the model wrote, then pulls the four closest chunks for that document out of Vectorize.
3. The model reads the passages. If they are not enough, it can search again with a different query. The loop runs at most three steps, and the last step runs with tools switched off so it has to answer.
4. The answer streams to the browser. The pages behind it are collected along the way and shown under the answer as "Based on pages 3, 7".
5. Questions and answers are stored in D1, so a conversation survives a reload. The browser remembers the last conversation per document in `localStorage`.

The models live in `src/server/layer.ts` (chat) and `src/server/embedding-config.ts` (embeddings). Changing the embedding model or its dimensions means a new Vectorize index, since the dimensions are baked into `alchemy.run.ts`.

## Project layout

```
alchemy.run.ts          Cloudflare resources and Worker bindings
migrations/             D1 migrations, run on deploy
src/routes/             TanStack Start routes
src/atoms/              Effect Atom state
src/components/         Interface
src/server/api.ts       Effect HTTP API definition
src/server/document/    Upload, document state, D1 access
src/server/ingestion/   Queue consumer: chunk, embed, index
src/server/chat/        Agent loop, search tool, conversation history
src/server/retrieval/   Embed a query, search Vectorize
src/server/adapters/    Wrappers over R2, Queues, Vectorize, OpenAI, LangChain
```
