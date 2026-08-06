import { Effect, Schedule, Stream } from "effect";
import { Atom } from "effect/unstable/reactivity";

import type { DocumentStatus } from "@/server/document/schemas";
import { RagApiAtom } from "./api";

/** POST /api/documents. Call with { payload, headers }. */
export const ingestDocumentAtom = RagApiAtom.mutation(
  "documents",
  "ingestDocument",
);

const POLL_INTERVAL = "2 seconds";

export function isTerminalStatus(status: DocumentStatus["status"]) {
  return status === "ready" || status === "failed";
}

/**
 * GET /api/documents/:docId on a loop.
 *
 * A stream rather than a one-shot query, because the UI needs every step of
 * the job, not just its final state. The stream ends itself once the status is
 * terminal, so there is no interval to tear down: unmounting or switching
 * documents interrupts the fiber and the polling stops with it.
 */
export const documentStatusAtom = Atom.family((docId: string) =>
  RagApiAtom.runtime.atom(
    Stream.fromEffect(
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
  ),
);
