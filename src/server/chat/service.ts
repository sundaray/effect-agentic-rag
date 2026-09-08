import { Context, Effect, Layer, Match, Ref, Result, Stream } from "effect";
import { LanguageModel, type AiError } from "effect/unstable/ai";

import { DocumentRepo } from "@/server/document/repo";
import type { DocumentStatusValue } from "@/server/document/schemas";
import {
  ChatDocumentNotFoundError,
  ChatRateLimitedError,
  ChatUnavailableError,
  ConversationNotFoundError,
  DocumentIndexingFailedError,
  DocumentNotReadyError,
} from "@/server/chat/errors";
import { runAgentLoop } from "@/server/chat/agent-loop";
import { documentPrompt } from "@/server/chat/prompt";
import type {
  Answer,
  AskQuestionPayload,
  Conversation,
  ConversationHistoryMessage,
} from "@/server/chat/schemas";
import { MAX_CONVERSATION_TITLE_LENGTH } from "@/server/chat/schemas";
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

function automaticConversationTitle(question: string) {
  if (question.length <= MAX_CONVERSATION_TITLE_LENGTH) {
    return question;
  }

  return `${question.slice(0, MAX_CONVERSATION_TITLE_LENGTH - 1).trimEnd()}…`;
}

export class ChatService extends Context.Service<
  ChatService,
  {
    createConversation: (
      docId: string,
    ) => Effect.Effect<
      Conversation,
      | ChatDocumentNotFoundError
      | DocumentNotReadyError
      | DocumentIndexingFailedError
      | ChatUnavailableError
    >;

    listConversations: (
      docId: string,
    ) => Effect.Effect<ReadonlyArray<Conversation>, ChatUnavailableError>;

    renameConversation: (
      conversationId: string,
      docId: string,
      title: string,
    ) => Effect.Effect<
      Conversation,
      ConversationNotFoundError | ChatUnavailableError
    >;

    deleteConversation: (
      conversationId: string,
      docId: string,
    ) => Effect.Effect<
      { readonly id: string },
      ConversationNotFoundError | ChatUnavailableError
    >;

    getConversationHistory: (
      conversationId: string,
      docId: string,
    ) => Effect.Effect<
      ReadonlyArray<ConversationHistoryMessage>,
      ChatUnavailableError
    >;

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
          .listRecentMessages(payload.conversationId, 20)
          .pipe(Effect.mapError(() => new ChatUnavailableError({})));

        yield* conversations
          .appendMessage(payload.conversationId, "user", payload.question)
          .pipe(Effect.mapError(() => new ChatUnavailableError({})));

        yield* conversations
          .setAutomaticTitle(
            payload.conversationId,
            automaticConversationTitle(payload.question),
          )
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
              const pageNumbers = yield* Ref.get(pages);
              const sourcePages = [...new Set(pageNumbers)].sort(
                (firstPage, secondPage) => firstPage - secondPage,
              );

              yield* conversations
                .appendMessage(
                  payload.conversationId,
                  "assistant",
                  content,
                  sourcePages,
                )
                .pipe(Effect.mapError(() => new ChatUnavailableError({})));

              return {
                type: "sources",
                pages: sourcePages,
              } satisfies Answer;
            })),
          ),
        );
      });
    }

    function getConversationHistory(
      conversationId: string,
      docId: string,
    ) {
      return conversations
        .listConversationMessages(conversationId, docId)
        .pipe(Effect.mapError(() => new ChatUnavailableError({})));
    }

    function createConversation(docId: string) {
      return requireReadyDocument(docId).pipe(
        Effect.flatMap(() => conversations.createConversation(docId)),
        Effect.mapError((error) =>
          error._tag === "ConversationRepoError"
            ? new ChatUnavailableError({})
            : error,
        ),
      );
    }

    function listConversations(docId: string) {
      return conversations
        .listConversations(docId)
        .pipe(Effect.mapError(() => new ChatUnavailableError({})));
    }

    function renameConversation(
      conversationId: string,
      docId: string,
      title: string,
    ) {
      return conversations.renameConversation(conversationId, docId, title).pipe(
        Effect.mapError(() => new ChatUnavailableError({})),
        Effect.flatMap((conversation) =>
          conversation === null
            ? Effect.fail(new ConversationNotFoundError({ conversationId }))
            : Effect.succeed(conversation),
        ),
      );
    }

    function deleteConversation(conversationId: string, docId: string) {
      return conversations.deleteConversation(conversationId, docId).pipe(
        Effect.mapError(() => new ChatUnavailableError({})),
        Effect.flatMap((deleted) =>
          deleted
            ? Effect.succeed({ id: conversationId })
            : Effect.fail(new ConversationNotFoundError({ conversationId })),
        ),
      );
    }

    return ChatService.of({
      askQuestion,
      createConversation,
      listConversations,
      renameConversation,
      deleteConversation,
      getConversationHistory,
    });
  }),
);
