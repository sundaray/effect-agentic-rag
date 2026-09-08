import { HydrationBoundary } from "@effect/atom-react";
import { createFileRoute } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { Effect, Schema } from "effect";

import { ChatPage } from "./chat.$docId";

const conversationPageInputSchema = Schema.Struct({
  docId: Schema.String,
  conversationId: Schema.String,
});

const conversationPageState = createServerFn({ method: "GET" })
  .validator(Schema.toStandardSchemaV1(conversationPageInputSchema))
  .handler(({ data }) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { prefetchConversationPage } = yield* Effect.promise(() =>
          import("@/server/ssr/prefetch-conversation-page"),
        );

        return yield* prefetchConversationPage(data);
      }).pipe(
        Effect.tapCause((cause) =>
          Effect.logError("Prefetching the conversation page failed", cause),
        ),
        Effect.catchCause(() => Effect.succeed([])),
      ),
    ),
  );

export const Route = createFileRoute("/chat/$docId_/$conversationId")({
  loader: ({ params }) => conversationPageState({ data: params }),
  component: ConversationChatPage,
});

function ConversationChatPage() {
  const { docId, conversationId } = Route.useParams();
  const dehydratedState = Route.useLoaderData();

  return (
    <HydrationBoundary state={dehydratedState}>
      <ChatPage
        key={conversationId}
        docId={docId}
        conversationId={conversationId}
      />
    </HydrationBoundary>
  );
}
