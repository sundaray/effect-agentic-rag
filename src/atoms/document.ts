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
 *
 * `null` is a real key here, and it answers with a stream that never emits. The
 * form reads this atom on every render, including before anything has been
 * uploaded, and a hook cannot be called only some of the time. Accepting a null
 * id is what lets one component own the whole run, rather than handing over to
 * a second component the moment an id exists.
 */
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
  ),
);
