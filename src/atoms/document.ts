import { Effect, Schedule, Stream } from "effect";
import { Atom } from "effect/unstable/reactivity";

import type { DocumentStatus } from "@/server/document/schemas";
import { RagApiAtom } from "./api";

export const ingestDocumentAtom = RagApiAtom.mutation(
  "documents",
  "ingestDocument",
);

const POLL_INTERVAL = "2 seconds";

export function isTerminalStatus(status: DocumentStatus["status"]) {
  return status === "ready" || status === "failed";
}

export const documentStatusAtom = Atom.family((docId: string | null) =>
  RagApiAtom.runtime.atom(
    docId === null
      ? Stream.never
      : Stream.fromEffect(
          Effect.gen(function* () {
            const client = yield* RagApiAtom;
            return yield* client.documents.getDocumentStatus({
              params: { docId },
            });
          }),
        ).pipe(
          Stream.forever,
          Stream.schedule(Schedule.spaced(POLL_INTERVAL)),
          Stream.takeUntil((status) => isTerminalStatus(status.status)),
        ),
  ).pipe(Atom.withServerValueInitial),
);
