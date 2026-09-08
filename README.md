# Agentic RAG

![The app answering questions about a PDF, with the pages each answer came from](docs/chat-with-pdf-home-page.png)

This is a demo showing how to build an agentic RAG app for chatting with PDFs.

Upload a PDF, ask questions about it, and get answers grounded in the document along with the page numbers the answers came from.

## Tech stack

This is a TanStack Start app deployed as a Cloudflare Worker using Alchemy. The app uses the following technologies:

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

The app uses OpenAI's embedding model to turn text into vectors and a text generation model to write answers. This is the only part that costs money, and the cost is minimal. Embedding a short PDF and asking 20 to 30 questions will cost you a few cents.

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
