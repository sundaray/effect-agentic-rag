import { Effect } from "effect";
import { HttpApiBuilder } from "effect/unstable/httpapi";

import { ragApi } from "../api";
import { DocumentService } from "./service";

export const documentsGroupLayer = HttpApiBuilder.group(
  ragApi,
  "documents",
  (handlers) =>
    Effect.gen(function* () {
      const { ingestDocument, getDocumentStatus } = yield* DocumentService;

      return handlers
        .handle("ingestDocument", (ctx) =>
          ingestDocument(ctx.headers["idempotency-key"], ctx.payload),
        )
        .handle("getDocumentStatus", (ctx) =>
          getDocumentStatus(ctx.params.docId),
        );
    }),
);
