import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { createServer as createViteServer } from 'vite'
import {
  createDefaultFdeContext,
  createFdeRequestHandler,
} from '@deepseek-ai/dsh-fde-workbench-server'
import { buildExpertCatalogPayload, seedFdeWorkbench } from './src/server/seed-fde.ts'

const rootDir = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT ?? 3000)

async function startServer() {
  const app = express()

  const fde = createDefaultFdeContext({
    dataDir: path.join(rootDir, '.dsh-home', 'fde-workbench'),
    mode: 'dual',
  })
  const seed = seedFdeWorkbench(fde, PORT)
  const fdeHandler = createFdeRequestHandler(fde)

  // Local loopback OpenAI-compatible mock endpoint so the 3-second intranet LLM
  // probe executes a real HTTP round-trip in sandboxed environments.
  app.post('/api/fde-mock-llm/v1/chat/completions', express.json(), (_req, res) => {
    res.json({
      id: 'chatcmpl-fde-probe',
      object: 'chat.completion',
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: '{"ok":true}',
            tool_calls: [
              {
                id: 'call_probe_1',
                type: 'function',
                function: { name: 'probe_ping', arguments: '{"ok":true}' },
              },
            ],
          },
          finish_reason: 'stop',
        },
      ],
    })
  })

  // Smart Secretary Digital Employee catalog API (same-origin replacement for :8080)
  app.get('/api/experts', (_req, res) => {
    res.json(buildExpertCatalogPayload())
  })

  // FDE Workbench API routes (/api/fde/*)
  app.use('/api/fde', (req, res, next) => {
    const fullUrl = `/api/fde${req.url === '/' ? '' : req.url}`
    // Map static 'conn_bomp_prod' alias used by FdeStudioWorkbench to the seeded adapter id
    const mappedUrl =
      seed.primaryAdapterId && fullUrl.includes('/adapters/conn_bomp_prod/')
        ? fullUrl.replace('/adapters/conn_bomp_prod/', `/adapters/${seed.primaryAdapterId}/`)
        : fullUrl
    req.url = mappedUrl
    void fdeHandler(req, res).catch(next)
  })

  // Serve Smart Secretary static assets from apps/web/public in all modes
  const publicDir = path.join(rootDir, 'apps', 'web', 'public')
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir))
  }

  const isProd = process.env.NODE_ENV === 'production'
  if (!isProd) {
    const vite = await createViteServer({
      root: rootDir,
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    })
    app.use(vite.middlewares)
  } else {
    const distDir = path.join(rootDir, 'dist')
    app.use(express.static(distDir))
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'))
    })
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[FDE Studio × Smart Secretary] listening on http://0.0.0.0:${PORT} (seeded projects=${seed.projectsCreated}, profiles=${seed.profilesCreated})`,
    )
  })
}

void startServer()
