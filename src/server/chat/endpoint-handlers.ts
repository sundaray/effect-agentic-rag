import { Effect } from "effect";
import { HttpApiBuilder } from "effect/unstable/httpapi";

import { ragApi } from "../api";
import { ChatService } from "./service";

export const chatGroupLayer = HttpApiBuilder.group(ragApi, "chat", (handlers) =>
  Effect.gen(function* () {
    const { askQuestion } = yield* ChatService;

    return handlers.handle("askQuestion", (ctx) => askQuestion(ctx.payload));
  }),
);
