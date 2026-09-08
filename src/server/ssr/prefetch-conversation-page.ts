import { Effect, Layer } from "effect";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import {
  AsyncResult,
  Atom,
  AtomRegistry,
  Hydration,
} from "effect/unstable/reactivity";

import { conversationHistoryAtom, conversationListAtom } from "@/atoms/chat";
import {
  ConversationRepo,
  conversationRepoLayer,
} from "../chat/conversation-repo";
import { WorkerEnvironment, workerEnvironmentLive } from "../env";

export function prefetchConversationPage({
  conversationId,
  docId,
}: {
  readonly conversationId: string;
  readonly docId: string;
}) {
  return Effect.gen(function* () {
    const env = yield* WorkerEnvironment;
    const repoLayer = conversationRepoLayer(env.DB).pipe(
      Layer.provide(NodeCrypto.layer),
    );

    const [history, conversations] = yield* Effect.gen(function* () {
      const repo = yield* ConversationRepo;

      return yield* Effect.all(
        [
          Effect.exit(repo.listConversationMessages(conversationId, docId)),
          Effect.exit(repo.listConversations(docId)),
        ],
        { concurrency: "unbounded" },
      );
    }).pipe(Effect.provide(repoLayer));

    const registry = yield* Effect.acquireRelease(
      Effect.sync(() =>
        AtomRegistry.make({
          initialValues: [
            ...(history._tag === "Success"
              ? [
                  Atom.initialValue(
                    conversationHistoryAtom(conversationId, docId),
                    AsyncResult.success(history.value),
                  ),
                ]
              : []),
            ...(conversations._tag === "Success"
              ? [
                  Atom.initialValue(
                    conversationListAtom(docId),
                    AsyncResult.success(conversations.value),
                  ),
                ]
              : []),
          ],
        }),
      ),
      (registry) => Effect.sync(() => registry.dispose()),
    );

    return Hydration.dehydrate(registry);
  }).pipe(Effect.provide(workerEnvironmentLive), Effect.scoped);
}
