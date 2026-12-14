import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { createServer as createViteServer } from 'vite'
import { resolveWorkbenchMode } from '@deepseek-ai/dsh-fde-workbench-core'
import {
  createDefaultFdeContext,
  createFdeRequestHandler,
} from '@deepseek-ai/dsh-fde-workbench-server'
import { buildExpertCatalogPayload, seedFdeWorkbench } from './src/server/seed-fde.ts'

const rootDir = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT ?? 3000)

async function startServer() {
  const app = express()
  app.set('trust proxy', 1)
  const workbenchMode = resolveWorkbenchMode()

  const fdeDataDir =
    process.env.FDE_DATA_DIR?.trim() || path.join(rootDir, '.fde-data', 'workbench')
  const fde = createDefaultFdeContext({
    dataDir: fdeDataDir,
    mode: workbenchMode,
  })
  const seed = seedFdeWorkbench(fde, PORT)
  const fdeHandler = createFdeRequestHandler(fde)

  // Local loopback OpenAI-compatible mock endpoints so the 3-second intranet LLM
  // probe executes real HTTP round-trips for /chat/completions and /models.
  app.get('/api/fde-mock-llm/v1/models', (_req, res) => {
    res.json({
      object: 'list',
      data: [
        { id: 'deepseek-chat', object: 'model', max_model_len: 65536 },
        { id: 'deepseek-reasoner', object: 'model', max_model_len: 65536 },
      ],
    })
  })

  app.post('/api/fde-mock-llm/v1/chat/completions', express.json(), (req, res) => {
    const model = String((req.body as { model?: string } | undefined)?.model ?? '')
    const isReasoner = model.toLowerCase().includes('reasoner') || model.toLowerCase().includes('r1')
    res.json({
      id: 'chatcmpl-fde-probe',
      object: 'chat.completion',
      choices: [
        {
          index: 0,
          message: isReasoner
            ? {
                role: 'assistant',
                reasoning_content: 'Intranet protocol check verified.',
                content: '{"ok":true}',
              }
            : {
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

  // Local loopback BOMP 6.5 reference mock endpoints for local end-to-end adapter verification
  app.get('/api/fde-mock-bomp/api/skills', (_req, res) => {
    res.json({
      items: [
        { slug: 'customer-segment-lookup', status: 'online', ontoDeps: ['retail_crm_dw'], version: '2.1.0' },
        { slug: 'npl-evidence-checker', status: 'online', ontoDeps: ['npl_recovery_dw'], version: '2.1.0' },
      ],
    })
  })
  app.get('/api/fde-mock-bomp/api/experts', (_req, res) => {
    res.json({
      items: [
        { key: 'retail-crm-agent', name: '零售CRM主Agent', status: 'active', tools: ['ontology_query'], caps: ['customer-segment-lookup'] },
      ],
    })
  })
  app.get('/api/fde-mock-bomp/api/schema/check', (_req, res) => {
    res.json({ score: 96, errors: [], warnings: [] })
  })
  app.post('/api/fde-mock-bomp/api/ontadmin/import', (_req, res) => {
    res.json({ ok: true, version: 'v3.3' })
  })
  app.post('/api/fde-mock-bomp/api/skills/import', (_req, res) => {
    res.json({ ok: true })
  })
  app.patch('/api/fde-mock-bomp/api/skills/:slug/meta', (_req, res) => {
    res.json({ ok: true })
  })
  app.post('/api/fde-mock-bomp/api/tools', express.json(), (_req, res) => {
    res.json({ ok: true })
  })
  app.post('/api/fde-mock-bomp/api/experts', express.json(), (req, res) => {
    const body = (req.body ?? {}) as { name?: string }
    res.json({ ok: true, key: body.name ?? 'fde-agent' })
  })
  app.patch('/api/fde-mock-bomp/api/experts/:key', express.json(), (req, res) => {
    res.json({ ok: true, key: req.params.key })
  })
  app.post('/api/fde-mock-bomp/api/open/v1/agent/chat', express.json(), (req, res) => {
    const body = (req.body ?? {}) as { agent?: string; question?: string }
    res.json({
      answer: `已通过目标平台受理「${body.question ?? ''}」，所有字段均来自已物化白名单且无敏感明文泄露。`,
      runId: `run_${Date.now()}`,
    })
  })
  app.get('/api/fde-mock-bomp/api/experts/:key/monitor', (_req, res) => {
    res.json({
      summary: {
        latest: { durationMs: 380, toolCount: 2 },
        avgDurationMs: 410,
        p95DurationMs: 620,
      },
    })
  })

  // Local loopback Dify Enterprise v1 reference mock endpoints for DifyAdapter verification
  app.get('/api/fde-mock-bomp/v1/datasets', (_req, res) => {
    res.json({ data: [{ id: 'retail_crm_dw', name: '零售CRM知识库' }], score: 97, errors: [], warnings: [] })
  })
  app.post('/api/fde-mock-bomp/v1/datasets/import', express.json(), (_req, res) => {
    res.json({ ok: true, batch: `dify-batch-${Date.now()}` })
  })
  app.post('/api/fde-mock-bomp/v1/tools/custom/register', express.json(), (_req, res) => {
    res.json({ ok: true, tool_id: `dify_tool_${Date.now()}` })
  })
  app.post('/api/fde-mock-bomp/v1/apps/publish', express.json(), (req, res) => {
    const body = (req.body ?? {}) as { app_code?: string }
    res.json({ ok: true, app_id: body.app_code ?? 'dify-enterprise-app' })
  })
  app.post('/api/fde-mock-bomp/v1/chat-messages', express.json(), (req, res) => {
    const body = (req.body ?? {}) as { query?: string }
    res.json({
      answer: `[Dify 企业版] 已完成内网受控推理：「${body.query ?? ''}」，字段均通过物化白名单校验。`,
      message_id: `dify_msg_${Date.now()}`,
    })
  })
  app.get('/api/fde-mock-bomp/v1/messages', (_req, res) => {
    res.json({ durationMs: 340, toolCount: 2, avgDurationMs: 365, p95DurationMs: 540 })
  })

  // Smart Secretary Digital Employee catalog API (same-origin replacement for :8080)
  app.get('/api/experts', (_req, res) => {
    res.json(buildExpertCatalogPayload())
  })

  // FDE Workbench API routes (/api/fde/*)
  app.use('/api/fde', (req, res, next) => {
    if (workbenchMode === 'secretary' && req.url !== '/health') {
      res.status(404).json({ error: 'DSH_WORKBENCH_MODE=secretary: FDE routes disabled' })
      return
    }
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
        allowedHosts: true,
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
