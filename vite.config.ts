import path from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const rootDir = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  plugins: [tailwindcss(), react()],
  publicDir: path.resolve(rootDir, 'apps/web/public'),
  esbuild: {
    tsconfigRaw: {
      compilerOptions: {
        jsx: 'react-jsx',
        useDefineForClassFields: true,
      },
    },
  },
  resolve: {
    alias: {
      '@deepseek-ai/dsh-client-store': path.resolve(rootDir, 'src/shims/dsh-client-store.ts'),
      '@deepseek-ai/dsh-client-ui-primitives/client': path.resolve(
        rootDir,
        'src/shims/dsh-client-ui-primitives.tsx',
      ),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    hmr: process.env.DISABLE_HMR !== 'true',
  },
})
