import { Context, Effect, Layer, Match, Ref, Result, Stream } from "effect";
import { LanguageModel, type AiError } from "effect/unstable/ai";

import { DocumentRepo } from "@/server/document/repo";
import type { DocumentStatusValue } from "@/server/document/schemas";
import {
  ChatDocumentNotFoundError,
  ChatRateLimitedError,
  ChatUnavailableError,
  DocumentIndexingFailedError,
  DocumentNotReadyError,
} from "@/server/chat/errors";
import { runAgentLoop } from "@/server/chat/agent-loop";
import { documentPrompt } from "@/server/chat/prompt";
import type { Answer, AskQuestionPayload } from "@/server/chat/schemas";
import { RetrievalService } from "@/server/retrieval/service";
import type { SearchDocumentError } from "@/server/chat/tools/search-document";
import { ConversationRepo } from "@/server/chat/conversation-repo";

function answerFailure(error: AiError.AiError) {
  return error.reason._tag === "RateLimitError"
    ? new ChatRateLimitedError({})
    : new ChatUnavailableError({});
}

function agentFailure(error: AiError.AiError | SearchDocumentError) {
  return error._tag === "SearchDocumentError"
    ? error.rateLimited
      ? new ChatRateLimitedError({})
      : new ChatUnavailableError({})
    : answerFailure(error);
}

type DocumentProblem =
  | ChatDocumentNotFoundError
  | DocumentNotReadyError
  | DocumentIndexingFailedError;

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

export const chatServiceLive = Layer.effect(
  ChatService,
  Effect.gen(function* () {
    const documents = yield* DocumentRepo;
    const languageModel = yield* LanguageModel.LanguageModel;
    const retrieval = yield* RetrievalService;
    const conversations = yield* ConversationRepo;

    function requireReadyDocument(docId: string) {
      return documents.findStatus(docId).pipe(
        Effect.mapError(() => new ChatUnavailableError({})),
        Effect.flatMap((status): Effect.Effect<void, DocumentProblem> => {
          if (status === null) {
            return Effect.fail(new ChatDocumentNotFoundError({ docId }));
          }

          const problem = documentProblem(docId)(status.status);

          return problem === undefined
            ? Effect.void
            : Effect.fail(problem);
        }),
      );
    }

    function askQuestion(payload: AskQuestionPayload) {
      return Effect.gen(function* () {
        yield* requireReadyDocument(payload.docId);

        yield* conversations
          .ensureConversation(payload.conversationId, payload.docId)
          .pipe(Effect.mapError(() => new ChatUnavailableError({})));

        const history = yield* conversations
          .listMessages(payload.conversationId, 20)
          .pipe(Effect.mapError(() => new ChatUnavailableError({})));

        yield* conversations
          .appendMessage(payload.conversationId, "user", payload.question)
          .pipe(Effect.mapError(() => new ChatUnavailableError({})));

        const prompt = documentPrompt(payload.question, history);
        const pages = yield* Ref.make<ReadonlyArray<number>>([]);
        const answerText = yield* Ref.make("");

        const answer = runAgentLoop(payload.docId, prompt).pipe(
          Stream.tap((part) => {
            if (part.type === "text-delta") {
              return Ref.update(answerText, (current) => current + part.delta);
            }

            if (part.type === "tool-call") {
              return Effect.logInfo("Model requested document search").pipe(
                Effect.annotateLogs({
                  method: "ChatService.askQuestion",
                  docId: payload.docId,
                  toolCallId: part.id,
                  query: part.params.query,
                }),
              );
            }

            if (part.type === "tool-result" && !part.isFailure) {
              return Effect.logInfo("Document search completed").pipe(
                Effect.annotateLogs({
                  method: "ChatService.askQuestion",
                  docId: payload.docId,
                  chunkCount: part.result.length,
                }),
              );
            }

            return Effect.void;
          }),
          Stream.tap((part) =>
            part.type === "tool-result" && !part.isFailure
              ? Ref.update(pages, (currentPages) => [
                  ...currentPages,
                  ...part.result.map((chunk) => chunk.page),
                ])
              : Effect.void,
          ),
          Stream.filterMap((part) =>
            part.type === "text-delta"
              ? Result.succeed(part.delta)
              : Result.fail(part),
          ),
          Stream.map((text): Answer => ({ type: "token", text })),
          Stream.mapError(agentFailure),
          Stream.provideService(LanguageModel.LanguageModel, languageModel),
          Stream.provideService(RetrievalService, retrieval),
        );

        return answer.pipe(
          Stream.concat(
            Stream.fromEffect(Effect.gen(function* () {
              const content = yield* Ref.get(answerText);
              yield* conversations
                .appendMessage(
                  payload.conversationId,
                  "assistant",
                  content,
                )
                .pipe(Effect.mapError(() => new ChatUnavailableError({})));

              const pageNumbers = yield* Ref.get(pages);
              return {
                type: "sources",
                pages: [...new Set(pageNumbers)].sort(
                  (firstPage, secondPage) => firstPage - secondPage,
                ),
              } satisfies Answer;
            })),
          ),
        );
      });
    }

    return ChatService.of({ askQuestion });
  }),
);
