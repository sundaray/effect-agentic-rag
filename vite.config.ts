import { fileURLToPath } from 'node:url'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import tailwindcss from '@tailwindcss/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Agentation is a dev-only annotation toolbar. It is loaded through a dynamic
// import, which Rollup still emits as a 400 KB+ chunk even though the DEV guard
// means it is never fetched. Alias it to an empty stub for builds so the real
// package stays out of dist/.
const agentationStub = fileURLToPath(
  new URL('./src/components/dev/agentation-stub.ts', import.meta.url),
)

export default defineConfig(({ command }) => ({
  server: {
    port: 3000,
  },
  resolve: {
    tsconfigPaths: true,
    alias:
      command === 'build'
        ? [{ find: /^agentation$/, replacement: agentationStub }]
        : [],
  },
  plugins: [
    tanstackStart(),
    viteReact(),
    tailwindcss(),
  ],
}))
