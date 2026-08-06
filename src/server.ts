import handler, { createServerEntry } from "@tanstack/react-start/server-entry";
import { Effect } from "effect";
import type { ExecutionContext, MessageBatch } from "@cloudflare/workers-types";

import { setWorkerEnv, type WorkerEnv } from "./server/env";
import { runIngestJob } from "./server/ingestion/consumer";
import { servicesLayer } from "./server/layer";

const server = createServerEntry({
  // Annotated rather than left to contextual typing: ServerEntry's `fetch` is
  // a conditional type, which not every TypeScript version resolves here.
  fetch(request: Request) {
    return handler.fetch(request);
  },
});

export default {
  fetch(request: Request, env: WorkerEnv, _ctx: ExecutionContext) {
    setWorkerEnv(env);
    return server.fetch(request);
  },

  async queue(
    batch: MessageBatch<unknown>,
    env: WorkerEnv,
    _ctx: ExecutionContext,
  ) {
    setWorkerEnv(env);

    for (const message of batch.messages) {
      const outcome = await Effect.runPromise(
        runIngestJob(message.body, message.attempts).pipe(
          Effect.provide(servicesLayer()),
        ),
      );

      if (outcome._tag === "Retry") {
        message.retry({ delaySeconds: outcome.delaySeconds });
      } else {
        message.ack();
      }
    }
  },
};
