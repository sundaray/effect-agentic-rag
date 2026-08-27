import { fileURLToPath } from 'node:url'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import tailwindcss from '@tailwindcss/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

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
