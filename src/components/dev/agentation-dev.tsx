import { Suspense, lazy, useEffect, useState } from "react";

/**
 * Dev-only wrapper around the Agentation annotation toolbar.
 *
 * Agentation is client-only: it reads the DOM, uses useLayoutEffect, and
 * renders through a portal. TanStack Start renders the root on the server
 * first, so the toolbar is loaded lazily and only after the first mount.
 *
 * The call site in __root.tsx is guarded by import.meta.env.DEV, so this never
 * renders in a production build.
 */

const Agentation = lazy(async () => {
  const agentation = await import("agentation");
  return { default: agentation.Agentation };
});

export function AgentationDev() {
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  if (!isMounted) return null;

  return (
    <Suspense fallback={null}>
      {/* Drop the endpoint prop if you are not running the agentation MCP server. */}
      <Agentation endpoint="http://localhost:4747" />
    </Suspense>
  );
}
