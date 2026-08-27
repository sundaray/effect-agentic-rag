import { Suspense, lazy, useEffect, useState } from "react";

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
      <Agentation endpoint="http://localhost:4747" />
    </Suspense>
  );
}
