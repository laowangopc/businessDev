import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { EncryptedCredentialVault, FdeWorkbenchStore } from '@deepseek-ai/dsh-fde-workbench-core'
import { createFdeRequestHandler } from './router.ts'

describe('packages/fde-workbench/server HTTP integration', () => {
  let tempDir: string
  let store: FdeWorkbenchStore
  let server: Server
  let baseUrl: string

  before(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'fde-server-test-'))
    store = new FdeWorkbenchStore(join(tempDir, 'fde.sqlite3'))
    const vault = new EncryptedCredentialVault({ vaultDir: join(tempDir, 'vault') })
    const workspacesRoot = join(tempDir, 'workspaces')

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      // Mock intranet LLM endpoints
      if (url.endsWith('/v1/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'deepseek-chat', max_model_len: 65536 }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      if (url.endsWith('/v1/chat/completions')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string; tools?: unknown[]; response_format?: unknown }
        if (body.model?.includes('reasoner')) {
          return new Response(
            JSON.stringify({
              choices: [{ message: { role: 'assistant', content: '{"ok":true}', reasoning_content: 'step' } }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (body.tools) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    role: 'assistant',
                    content: null,
                    tool_calls: [{ id: 'c1', type: 'function', function: { name: 'ping_tool', arguments: '{"value":"ok"}' } }],
                  },
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({ choices: [{ message: { role: 'assistant', content: '{"ok":true}' } }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      // Mock BOMP 6.5 & 8798 Eval Workbench endpoints
      if (url.includes(':8798/api/health')) {
        return new Response(JSON.stringify({ status: 'ok' }), { status: 200 })
      }
      if (url.includes(':8798/api/projects') && url.endsWith('/batches')) {
        return new Response(JSON.stringify({ batchId: 'batch-101', status: 'running' }), { status: 200 })
      }
      if (url.includes('/api/ontadmin/import')) {
        return new Response(JSON.stringify({ ok: true, version: 'v1.2.0' }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true, answer: '已通过本地模拟平台回复' }), { status: 200 })
    }

    const handler = createFdeRequestHandler({
      store,
      vault,
      workspacesRoot,
      mode: 'dual',
      fetchImpl: mockFetch,
    })

    server = createServer((req, res) => {
      void handler(req, res)
    })
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve())
    })
    const addr = server.address() as { port: number }
    baseUrl = `http://127.0.0.1:${addr.port}`
  })

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    store.close()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('handles full Sprint 1-3 workflow: project -> branch checkout -> LLM probe & route -> 403 protected domain -> diff extract -> 8798 batch', async () => {
    // 1. Health
    const healthRes = await fetch(`${baseUrl}/api/fde/health`)
    assert.equal(healthRes.status, 200)
    const health = (await healthRes.json()) as { ok: boolean; mode: string }
    assert.equal(health.ok, true)
    assert.equal(health.mode, 'dual')

    // 2. Create project & checkout branch
    const createProjRes = await fetch(`${baseUrl}/api/fde/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ slug: 'api-test-bank', name: '接口测试银行项目' }),
    })
    assert.equal(createProjRes.status, 201)
    const createdProj = (await createProjRes.json()) as { project: { id: string } }
    const pid = createdProj.project.id

    const checkoutRes = await fetch(`${baseUrl}/api/fde/projects/${pid}/branches/checkout`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'staging', createIfMissing: true }),
    })
    assert.equal(checkoutRes.status, 200)
    const checkoutData = (await checkoutRes.json()) as { branch: { name: string } }
    assert.equal(checkoutData.branch.name, 'staging')

    // 3. Create LLM profiles, probe, and test dual-model routing
    const v3Res = await fetch(`${baseUrl}/api/fde/llm-profiles`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'V3-Fast',
        role: 'fast_tool',
        provider: 'deepseek',
        baseUrl: 'http://127.0.0.1:18000/v1',
        modelName: 'deepseek-chat',
        apiKey: 'sk-test-v3-secret-key',
      }),
    })
    assert.equal(v3Res.status, 201)
    const v3Profile = (await v3Res.json()) as { profile: { id: string; masked_api_key: string } }
    assert.ok(!v3Profile.profile.masked_api_key.includes('secret'))

    const probeRes = await fetch(`${baseUrl}/api/fde/llm-profiles/${v3Profile.profile.id}/probe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ timeoutMs: 3000 }),
    })
    assert.equal(probeRes.status, 200)
    const probed = (await probeRes.json()) as { capabilities: { supportsTools: boolean } }
    assert.equal(probed.capabilities.supportsTools, true)

    const routeRes = await fetch(`${baseUrl}/api/fde/llm-profiles/route`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ task: 'tool_execution' }),
    })
    assert.equal(routeRes.status, 200)
    const routeData = (await routeRes.json()) as { slot: string; profile: { id: string } }
    assert.equal(routeData.slot, 'fast_tool')
    assert.equal(routeData.profile.id, v3Profile.profile.id)

    // 4. Create Bomp65 adapter and verify 403 block on ipc_mfg_dd + 200 on allowed replica
    const adapterRes = await fetch(`${baseUrl}/api/fde/projects/${pid}/adapters`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        adapterType: 'bomp65',
        baseUrl: 'http://127.0.0.1:18080',
        adminJwt: 'jwt-test',
        protectedDomains: ['ipc_mfg_dd'],
      }),
    })
    assert.equal(adapterRes.status, 201)
    const adapterData = (await adapterRes.json()) as { adapter: { id: string } }
    const aid = adapterData.adapter.id

    const blockedRes = await fetch(`${baseUrl}/api/fde/projects/${pid}/adapters/${aid}/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'syncOntology', domainId: 'ipc_mfg_dd' }),
    })
    assert.equal(blockedRes.status, 403)
    const blockedJson = (await blockedRes.json()) as { code: string }
    assert.equal(blockedJson.code, 'PROTECTED_DOMAIN_WRITE_BLOCKED')

    const allowedRes = await fetch(`${baseUrl}/api/fde/projects/${pid}/adapters/${aid}/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'syncOntology', domainId: 'api_test_bank_dw' }),
    })
    assert.equal(allowedRes.status, 200)

    // 5. Staging Diff -> extract -> 8798 batch bridge
    const diffRes = await fetch(`${baseUrl}/api/fde/projects/${pid}/staging-diffs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        agentSlug: 'api-agent',
        diffSummary: '取数不准：需关联日终余额表',
      }),
    })
    assert.equal(diffRes.status, 201)

    const extractRes = await fetch(`${baseUrl}/api/fde/projects/${pid}/staging-diffs/extract`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    assert.equal(extractRes.status, 200)
    const extracted = (await extractRes.json()) as { extractedCount: number }
    assert.equal(extracted.extractedCount, 1)

    const batchRes = await fetch(`${baseUrl}/api/fde/projects/${pid}/eval/workbench/batches`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ evalProjectId: 'eval-p1', agentId: 'eval-a1', split: 'regression', concurrency: 20 }),
    })
    assert.equal(batchRes.status, 200)
  })
})
