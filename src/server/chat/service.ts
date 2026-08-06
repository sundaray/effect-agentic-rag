import { Context, Effect, Layer, Match, Stream } from "effect";
import type { AiError } from "effect/unstable/ai";

import { ChatCompletionService } from "../adapters/chat-completion-service";
import {
  EmbeddingError,
  EmbeddingService,
} from "../adapters/embedding-service";
import { VectorStoreService } from "../adapters/vector-store-service";
import { DocumentRepo } from "../document/repo";
import type { DocumentStatusValue } from "../document/schemas";
import {
  ChatDocumentNotFoundError,
  ChatRateLimitedError,
  ChatUnavailableError,
  DocumentIndexingFailedError,
  DocumentNotReadyError,
} from "./errors";
import { groundedPrompt, noContextAnswer } from "./prompt";
import type { Answer, AskQuestionPayload } from "./schemas";

// How many chunks the answer is allowed to draw on. Small on purpose: more
// context is not better context, and every chunk is paid for twice, once in
// the prompt and once in the reader's patience.
const RETRIEVAL_TOP_K = 4;

/* ============================================================
 * Error mapping
 * ============================================================ */

// The provider tells us which failures clear on their own. Rate limiting does,
// so waiting is worth suggesting. Nothing else here does.
function answerFailure(error: AiError.AiError) {
  return error.reason._tag === "RateLimitError"
    ? new ChatRateLimitedError({})
    : new ChatUnavailableError({});
}

// The embedding adapter reports the same distinction in its own vocabulary.
function embeddingAnswerFailure(error: EmbeddingError) {
  return error.rateLimited
    ? new ChatRateLimitedError({})
    : new ChatUnavailableError({});
}

// The three reasons a document cannot answer, all settled before any token is
// written and so all ordinary HTTP responses.
type DocumentProblem =
  | ChatDocumentNotFoundError
  | DocumentNotReadyError
  | DocumentIndexingFailedError;

// The same three cases `blockedByStatus` matches on the chat page, in the same
// shape. Match rather than a chain of ifs so that adding a status to the union
// breaks this at compile time instead of quietly landing in a wrong branch.
function documentProblem(docId: string) {
  return Match.type<DocumentStatusValue>().pipe(
    Match.when("ready", () => undefined),
    Match.when("failed", () => new DocumentIndexingFailedError({ docId })),
    Match.whenOr(
      "pending",
      "processing",
      () => new DocumentNotReadyError({ docId }),
    ),
    Match.exhaustive,
  );
}

/* ============================================================
 * 1. DEFINITION
 * ============================================================ */

export class ChatService extends Context.Service<
  ChatService,
  {
    askQuestion: (
      payload: AskQuestionPayload,
    ) => Effect.Effect<
      Stream.Stream<Answer, ChatRateLimitedError | ChatUnavailableError>,
      | ChatDocumentNotFoundError
      | DocumentNotReadyError
      | DocumentIndexingFailedError
      | ChatRateLimitedError
      | ChatUnavailableError
    >;
  }
>()("rag/ChatService") {}

/* ============================================================
 * 2. IMPLEMENTATION
 * ============================================================ */

export const chatServiceLive = Layer.effect(
  ChatService,
  Effect.gen(function* () {
    const documents = yield* DocumentRepo;
    const embedding = yield* EmbeddingService;
    const vectorStore = yield* VectorStoreService;
    const chatCompletion = yield* ChatCompletionService;

    // POST /api/chat is a public endpoint, so the docId is client-supplied and
    // is checked here regardless of what the page did before navigating.
    function requireReadyDocument(docId: string) {
      return documents.findStatus(docId).pipe(
        Effect.mapError(() => new ChatUnavailableError({})),
        Effect.flatMap((status): Effect.Effect<void, DocumentProblem> => {
          if (status === null) {
            return Effect.fail(new ChatDocumentNotFoundError({ docId }));
          }
          const problem = documentProblem(docId)(status.status);
          return problem === undefined ? Effect.void : Effect.fail(problem);
        }),
      );
    }

    function askQuestion(payload: AskQuestionPayload) {
      return Effect.gen(function* () {
        yield* requireReadyDocument(payload.docId);

        // Embedding fails the same way the model does, so a rate limited
        // question reaches the reader as one, whichever call hit the limit.
        const queryVector = yield* embedding
          .embedQuery(payload.question)
          .pipe(Effect.mapError(embeddingAnswerFailure));

        const chunks = yield* vectorStore
          .retrieveChunks(payload.docId, queryVector, RETRIEVAL_TOP_K)
          .pipe(Effect.mapError(() => new ChatUnavailableError({})));

        // The pages the answer drew on, sent after it so they render under a
        // finished answer. Always sent, even when empty, so the client has one
        // shape to handle rather than two.
        const sources: Answer = {
          type: "sources",
          pages: [...new Set(chunks.map((chunk) => chunk.page))].sort(
            (firstPage, secondPage) => firstPage - secondPage,
          ),
        };

        // Nothing retrieved means nothing to ground an answer in. Calling the
        // model would spend tokens to be told what we already know.
        if (chunks.length === 0) {
          return Stream.make(
            {
              type: "token",
              text: noContextAnswer,
            } satisfies Answer,
            sources,
          );
        }

        const answer = chatCompletion
          .streamAnswer(groundedPrompt(chunks, payload.question))
          .pipe(
            Stream.map((text): Answer => ({ type: "token", text })),
            Stream.mapError(answerFailure),
          );

        return answer.pipe(Stream.concat(Stream.make(sources)));
      });
    }

    return ChatService.of({ askQuestion });
  }),
);
