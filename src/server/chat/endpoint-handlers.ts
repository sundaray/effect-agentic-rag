import { Effect } from "effect";
import { HttpApiBuilder } from "effect/unstable/httpapi";

import { ragApi } from "../api";
import { ChatService } from "./service";

export const chatGroupLayer = HttpApiBuilder.group(ragApi, "chat", (handlers) =>
  Effect.gen(function* () {
    const {
      askQuestion,
      createConversation,
      listConversations,
      renameConversation,
      deleteConversation,
      getConversationHistory,
    } = yield* ChatService;

    return handlers
      .handle("createConversation", (ctx) =>
        createConversation(ctx.payload.docId),
      )
      .handle("listConversations", (ctx) =>
        listConversations(ctx.params.docId),
      )
      .handle("renameConversation", (ctx) =>
        renameConversation(
          ctx.params.conversationId,
          ctx.payload.docId,
          ctx.payload.title,
        ),
      )
      .handle("deleteConversation", (ctx) =>
        deleteConversation(ctx.params.conversationId, ctx.payload.docId),
      )
      .handle("askQuestion", (ctx) => askQuestion(ctx.payload))
      .handle("getConversationHistory", (ctx) =>
        getConversationHistory(ctx.params.conversationId, ctx.query.docId),
      );
  }),
);
