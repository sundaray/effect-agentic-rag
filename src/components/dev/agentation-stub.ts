/**
 * Build-time replacement for the `agentation` package. See the alias in
 * vite.config.ts. The real toolbar only ever renders behind an
 * import.meta.env.DEV guard, so nothing calls this in a production build.
 */
export function Agentation(): null {
  return null;
}
