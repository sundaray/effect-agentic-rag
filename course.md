# Effect Agentic RAG Course Handoff

Last updated: 2026-08-25

Read this file before doing any work in this repository. It records the current repository state, the course direction, the user's workflow, and the next implementation step.

## Repository identity and safety

- Repository path: `/Users/hemanta/Documents/effect-agentic-rag`
- GitHub remote: `https://github.com/sundaray/effect-agentic-rag.git`
- This repository was copied from `effect-rag`, but it is an independent Git repository with its own remote.
- Never push changes from this repository to the `effect-rag` GitHub repository.
- Do not modify `/Users/hemanta/Documents/effect-rag` while working on this course unless the user explicitly asks.
- Read `AGENTS.md` before editing. In particular, use plain language, do not use em dashes, and avoid its banned words.

## How to work with the user

The user is writing the course code by hand to learn it.

- Do not type course implementation code into the repository for the user unless they explicitly ask you to fix or edit something.
- Give exact instructions such as which file to create or open, what code to type, and why the code exists.
- Prefer full-file code when the user asks for it.
- After the user finishes typing, inspect the diff, run `pnpm typecheck`, explain any problems, and let the user type corrections unless they ask you to fix them.
- The assistant manages chapter branches, commits, and pushes after the user's code has been reviewed.
- Chapter branches are cumulative. Each new code chapter starts from the previous code chapter.
- Theory-only chapters do not get branches.
- Use `@/` aliases for new internal imports. The user explicitly does not want relative imports in new course code.
- If internet research is needed, use only official primary documentation.
- The outline is a guide, not a fixed contract. Change chapter boundaries when implementation reveals a clearer teaching progression.
- Keep the course lean. Every code chapter must teach one important Agentic RAG or tool-calling idea, produce a meaningful architectural change, and ideally have an observable milestone.
- Avoid adding code solely to create a chapter. If a topic is conceptual and the code already exists, make it theory-only.

## Course objective

Transform the existing vanilla RAG application into a practical Agentic RAG application while teaching the difference clearly.

Vanilla RAG:

```text
User question
    -> application embeds the exact question
    -> application retrieves once
    -> model answers
```

Agentic RAG target:

```text
User question
    -> model decides what to search for
    -> application executes the retrieval tool
    -> model examines the evidence
    -> model searches again or answers
```

Conversation persistence and history will be added later. Conversation history helps with follow-up questions, but it is not what makes retrieval agentic.

## Git state at this handoff

Current branch:

```text
course/05-handle-retrieval-turn
```

This branch currently points at the chapter 4 commit and has no chapter 5 implementation commit yet.

Completed cumulative branches:

| Chapter | Branch | Commit | Purpose |
| --- | --- | --- | --- |
| Initial copy | `main` | `bff3a96` | Independent copy of the vanilla RAG repository |
| Creating the Retrieval Service | `course/01-retrieval-service` | `dcc32a5` | Combine query embedding and Vectorize retrieval behind `RetrievalService` |
| Defining the Document Search Tool | `course/02-document-search-tool` | `e1a2d15` | Define the model-visible `search_document` contract |
| Connecting the Tool to Retrieval | `course/03-connect-tool-to-retrieval` | `41a0308` | Attach the handler, trusted `docId`, and explicit tool error boundary |
| Giving the Tool to the Model | `course/04-give-tool-to-model` | `496c571` | Add the first required retrieval model turn |

All completed chapter branches above were pushed to GitHub.

The current chapter branch has not been pushed because it has no chapter commit yet.

`course.md` is a local handoff document. Do not include it in a course chapter commit unless the user explicitly asks to commit it.

## Completed implementation

### RetrievalService

File: `src/server/retrieval/service.ts`

It exposes:

```ts
searchDocument(docId, query)
```

The implementation performs:

```text
query
    -> EmbeddingService.embedQuery
    -> VectorStoreService.retrieveChunks(docId, vector, 4)
```

The retrieval limit now belongs to this service rather than `ChatService`.

### Document search tool

File: `src/server/chat/tools/search-document.ts`

The model-visible tool is:

```ts
search_document({ query: string })
```

Its success value is an array of:

```ts
{
  text: string;
  page: number;
  score: number;
}
```

It declares `SearchDocumentError` as its explicit failure type. Do not translate Vectorize failures into `AiError.InternalProviderError`. That was considered and rejected because it gives the error a misleading identity and loses useful retry information.

The handler factory is:

```ts
makeSearchDocumentToolkit(docId)
```

The model controls only `query`. The application closes over the trusted `docId`. The model must not control document identity, authorization, `topK`, thresholds, retries, or timeouts.

### First retrieval model turn

File: `src/server/chat/retrieval-turn.ts`

It currently exports:

```ts
runRetrievalTurn(docId, question)
```

It calls `LanguageModel.generateText` with:

```ts
toolkit: makeSearchDocumentToolkit(docId)
toolChoice: "required"
```

`"required"` guarantees that the first model turn retrieves, while the model still chooses the query.

The current file still imports the toolkit with a relative path. The next chapter should change it to:

```ts
import { makeSearchDocumentToolkit } from "@/server/chat/tools/search-document";
```

## Important Effect AI behavior

The installed versions are:

```text
effect: 4.0.0-beta.102
@effect/ai-openai: 4.0.0-beta.102
```

Use the installed source under `node_modules/effect/src/unstable/ai` as the exact API reference for this repository.

Important verified behavior:

- `Tool.make` defines the model-visible contract.
- `Toolkit.make` groups tools.
- `Toolkit.toLayer` or `Toolkit.toHandlers` attaches application handlers.
- `LanguageModel.generateText` accepts `toolkit` and `toolChoice`.
- With handlers attached, Effect AI automatically validates and executes requested tool calls.
- A non-streaming response exposes `text`, `content`, `toolCalls`, and `toolResults`.
- Effect AI executes the tool but does not automatically call the model again to synthesize the final answer.
- `Prompt.fromResponseParts(response.content)` can convert response parts into assistant and tool messages for the next model request.
- Use `toolChoice: "required"` for the first retrieval turn.
- Later agent turns should use `toolChoice: "auto"` so the model can search again or answer.
- The eventual loop must have a maximum number of steps.

## Current chapter

Title: **Handling the Retrieval Turn**

Branch:

```text
course/05-handle-retrieval-turn
```

### Explicit resume instruction from the user

The user ended the previous session before typing any chapter 5 code. They were tired and may resume the next day.

When the user starts a fresh session and asks to continue:

1. Do not move to another chapter.
2. Do not assume the chapter 5 instructions are still visible to the user.
3. First inspect the repository to confirm chapter 5 is still untouched.
4. Give the complete **Handling the Retrieval Turn** chapter instructions again.
5. Include the exact `retrieval-turn.ts` alias change.
6. Include the exact `Layer.provideMerge(languageModelLive)` change in `layer.ts`.
7. Include the complete final contents of `src/server/chat/service.ts`, not only a partial diff.
8. Explain how to run `pnpm typecheck` and `pnpm dev`, submit a real question, and inspect the development logs.
9. Wait for the user to type the code by hand. Do not implement it for them unless they explicitly ask.

This full chapter handoff is the first task for the fresh session.

The earlier idea named "Model Responses Are No Longer Just Text" is now a theory-only chapter. It should explain `response.text`, `response.toolCalls`, `response.toolResults`, and `response.content`, but it should not have a branch. Merely wrapping those fields in another object would add code without architectural value.

### Chapter 5 objective

Invoke `runRetrievalTurn` from the real `ChatService`, consume its structured tool results, and let students verify an actual model-selected retrieval query while using the application.

Observable flow:

```text
Question submitted in the UI
    -> ChatService calls runRetrievalTurn
    -> model calls search_document
    -> Effect AI executes the handler
    -> ChatService reads response.toolResults
    -> existing answer streaming continues
```

### Pending changes the user has not typed yet

Do not apply these changes for the user unless they explicitly request it. Give them instructions and let them type.

#### 1. Update the alias in `retrieval-turn.ts`

Replace the relative toolkit import with:

```ts
import { makeSearchDocumentToolkit } from "@/server/chat/tools/search-document";
```

#### 2. Preserve the LanguageModel service in `layer.ts`

Replace:

```ts
chatCompletionServiceLive.pipe(Layer.provide(languageModelLive)),
```

with:

```ts
chatCompletionServiceLive.pipe(Layer.provideMerge(languageModelLive)),
```

This both provides the model to `ChatCompletionService` and keeps it available for `ChatService`.

#### 3. Update `ChatService`

File: `src/server/chat/service.ts`

The final code for this chapter was already designed and compiled in a temporary copy. Its required changes are:

- Use alias imports.
- Import `LanguageModel`, `RetrievalService`, `runRetrievalTurn`, and the `SearchDocumentError` type.
- Remove `EmbeddingError`, `EmbeddingService`, and `VectorStoreService` from `ChatService`.
- Remove `RETRIEVAL_TOP_K` because it belongs to `RetrievalService`.
- Replace `embeddingAnswerFailure` with a mapper accepting `AiError.AiError | SearchDocumentError`.
- Obtain `LanguageModel.LanguageModel` and `RetrievalService` inside the `ChatService` Layer implementation.
- Replace the fixed `embedQuery` and `retrieveChunks` block with `runRetrievalTurn`.
- Treat a missing tool result or failed tool result as `ChatUnavailableError`.
- Flatten successful `toolResults` into retrieved chunks.
- In development only, log the model-selected query and returned chunk count.
- Leave the existing source calculation, no-context response, grounded prompt, and answer streaming in place for this intermediate chapter.

The planned central block is:

```ts
const retrievalTurn = yield* runRetrievalTurn(
  payload.docId,
  payload.question,
).pipe(
  Effect.provideService(
    LanguageModel.LanguageModel,
    languageModel,
  ),
  Effect.provideService(RetrievalService, retrieval),
  Effect.mapError(retrievalTurnFailure),
);

if (retrievalTurn.toolResults.length === 0) {
  return yield* Effect.fail(new ChatUnavailableError({}));
}

const failedToolResult = retrievalTurn.toolResults.find(
  (toolResult) => toolResult.isFailure,
);

if (failedToolResult !== undefined) {
  return yield* Effect.fail(new ChatUnavailableError({}));
}

const chunks = retrievalTurn.toolResults.flatMap(
  (toolResult) =>
    toolResult.isFailure ? [] : [...toolResult.result],
);

if (import.meta.env.DEV) {
  yield* Effect.forEach(
    retrievalTurn.toolCalls,
    (toolCall) =>
      Effect.logInfo("Model requested document search").pipe(
        Effect.annotateLogs({
          method: "ChatService.askQuestion",
          docId: payload.docId,
          toolCallId: toolCall.id,
          query: toolCall.params.query,
        }),
      ),
    { discard: true },
  );

  yield* Effect.logInfo("Document search completed").pipe(
    Effect.annotateLogs({
      method: "ChatService.askQuestion",
      docId: payload.docId,
      chunkCount: chunks.length,
    }),
  );
}
```

The planned error mapper is:

```ts
function retrievalTurnFailure(
  error: AiError.AiError | SearchDocumentError,
) {
  return error._tag === "SearchDocumentError"
    ? error.rateLimited
      ? new ChatRateLimitedError({})
      : new ChatUnavailableError({})
    : answerFailure(error);
}
```

The user asked whether `askQuestion` should be renamed because it now coordinates several steps. The decision was to keep `askQuestion` for now because public service methods describe the user goal, not every implementation step. When persisted conversations are added, consider renaming the capability to `respondToMessage` because the input will no longer be an isolated question.

### Verification for chapter 5

After the user types the changes:

```bash
pnpm typecheck
pnpm dev
```

Then upload a document, ask a question through the UI, and inspect the development terminal. Expected logs include:

```text
Model requested document search
Document search completed
```

The first log should include the model-generated `query`. The second should include `chunkCount`. The query may differ from the user's exact question, proving that the model selected the retrieval query.

The UI should still stream an answer and display source pages.

The development logs are guarded by `import.meta.env.DEV` so user-derived query text is not logged in production builds.

The current chapter is intentionally intermediate. It uses the tool result as chunks and then calls the existing `ChatCompletionService.streamAnswer` with the old grounded prompt. It does not yet continue the same model interaction.

## What comes after chapter 5

### Calling the Model Again

Teach how to preserve:

```text
system instruction
user question
assistant tool call
tool result
```

Use `Prompt.fromResponseParts(response.content)` and concatenate it with the original prompt before calling the model again. For this single-cycle milestone, prevent another search so the model produces the answer.

The key difference from chapter 5 is that the second model call continues from the tool interaction rather than receiving a newly constructed vanilla RAG prompt.

### Building the Bounded Agent Loop

After one correct model to tool to model cycle works:

- Let later turns use `toolChoice: "auto"`.
- If the model calls a tool, execute it, append the call and result, and continue.
- If the model returns final text, stop and return it.
- Set a maximum step count.
- Define behavior when the limit is reached.

This bounded, model-directed choice between another search and an answer is the central Agentic RAG mechanism.

### Adaptive retrieval and evidence management

Keep this section small and practical:

- Focused model-generated queries
- Multiple searches for multi-part questions
- Accumulating chunks and page citations
- Deduplicating repeated chunks
- Answering only from retrieved evidence
- Stopping when enough evidence exists
- Saying the document does not contain an answer

### Persistent conversation history

This is planned but not being coded yet.

Teach:

- Persist user and assistant messages.
- Load prior messages for a new request.
- Send bounded relevant history instead of unlimited history.
- Handle follow-up questions.
- Keep conversations associated with the correct document.
- Distinguish user-visible history from tool-call working state used while producing one answer.

### Production controls and evaluation

Keep this concise:

- Maximum steps, searches, time, tokens, and cost
- Empty retrieval and provider failures
- Authorization and application-controlled document identity
- Treat retrieved document content as untrusted evidence, not system instructions
- A small evaluation set covering one-search questions, multi-search questions, unanswerable questions, and conversational follow-ups
- Observe queries, search counts, pages, grounding, latency, and cost without leaking sensitive document contents

Do not expand this course into multi-agent systems, generic planners, reflection loops, MCP, web search, knowledge graphs, or long-term vector memory. Those are outside the core Agentic RAG learning objective.

## Development and verification notes

- Use `pnpm typecheck` after every code chapter.
- Use `pnpm dev` for binding-aware local development through Alchemy.
- `pnpm dev:vite` does not provide D1, R2, Queue, or Vectorize bindings and cannot exercise the real upload and retrieval flow.
- Preserve unrelated user changes in a dirty working tree.
- Do not commit or push until the user's typed code has been reviewed and type-checked.
- After a chapter is correct, commit and push its branch, then create the next cumulative code chapter branch.

## First action in a new session

1. Read `AGENTS.md` and this file completely.
2. Run read-only checks:

```bash
git branch --show-current
git status --short
git log -6 --oneline --decorate
```

3. Inspect the files named in the current chapter section because the user may have typed more code since this document was updated.
4. Do not assume chapter 5 is still untouched. Compare the repository with the pending checklist.
5. Continue from the actual repository state.
