import { createFileRoute } from "@tanstack/react-router";

import { webHandler } from "../../server/web-handler";

export const Route = createFileRoute("/api/$")({
  server: {
    handlers: {
      GET: ({ request }) => webHandler(request),
      POST: ({ request }) => webHandler(request),
      PUT: ({ request }) => webHandler(request),
      PATCH: ({ request }) => webHandler(request),
      DELETE: ({ request }) => webHandler(request),
      OPTIONS: ({ request }) => webHandler(request),
    },
  },
});
