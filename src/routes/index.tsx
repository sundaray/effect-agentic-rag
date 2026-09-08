import { useAtomValue } from "@effect/atom-react";
import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";

import { savedDocumentsAtom } from "@/atoms/saved-documents";
import { EmptyChatHome } from "@/components/chat/empty-chat-home";

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  return (
    <ClientOnly fallback={<EmptyChatHome />}>
      <ResumeLastChat />
    </ClientOnly>
  );
}

function ResumeLastChat() {
  const savedDocuments = useAtomValue(savedDocumentsAtom);
  const navigate = Route.useNavigate();
  const mostRecentDocument = savedDocuments[0];

  useEffect(() => {
    if (mostRecentDocument === undefined) return;

    void navigate({
      to: "/chat/$docId",
      params: { docId: mostRecentDocument.docId },
      replace: true,
    });
  }, [mostRecentDocument, navigate]);

  return <EmptyChatHome resuming={mostRecentDocument !== undefined} />;
}
