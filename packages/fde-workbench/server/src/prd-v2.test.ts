import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import {
  EncryptedCredentialVault,
  FdeWorkbenchStore,
  checkFdePermission,
  hasFdePermission,
} from '@deepseek-ai/dsh-fde-workbench-core'
import { createFdeRequestHandler } from './router.ts'

async function startTestServer() {
  const dir = mkdtempSync(join(tmpdir(), 'fde-prdv2-'))
  const store = new FdeWorkbenchStore(join(dir, 'fde.sqlite3'))
  const vault = new EncryptedCredentialVault({ vaultDir: join(dir, 'vault'), keyHex: 'b'.repeat(64) })
  const handler = createFdeRequestHandler({
    store,
    vault,
    workspacesRoot: join(dir, 'workspaces'),
    mode: 'dual',
    fetchImpl: async () =>
      new Response(JSON.stringify({ ok: true, version: 'v2.0', answer: 'ok' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  })
  const server = createServer((req, res) => {
    void handler(req, res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const addr = server.address() as { port: number }
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    cleanup: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()))
      store.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

describe('PRD v2.0 RBAC, CRUD APIs, Artifacts, and Security Guards', () => {
  it('enforces 5-role RBAC permission matrix accurately', () => {
    assert.equal(hasFdePermission('observer', 'project:read'), true)
    assert.equal(hasFdePermission('observer', 'project:write'), false)
    assert.equal(hasFdePermission('biz_expert', 'spec:edit'), true)
    assert.equal(hasFdePermission('biz_expert', 'deploy:prod'), false)
    assert.equal(hasFdePermission('auditor', 'eval:review'), true)
    assert.equal(hasFdePermission('auditor', 'prr:export'), true)
    assert.equal(hasFdePermission('auditor', 'skills:edit'), false)
    assert.equal(hasFdePermission('fde_engineer', 'deploy:staging'), true)
    assert.equal(hasFdePermission('fde_engineer', 'deploy:prod'), false)
    assert.equal(hasFdePermission('platform_admin', 'deploy:prod'), true)

    const denied = checkFdePermission('observer', 'deploy:prod')
    assert.equal(denied.allowed, false)
    assert.ok(denied.nextStepZh.includes('平台管理员'))
  })

  it('supports Project, LLM (including embedding), Adapter CRUD, pagination, RBAC 403, empId block & artifacts', async () => {
    const env = await startTestServer()
    try {
      // Observer cannot create project
      const obsBlocked = await fetch(`${env.baseUrl}/api/fde/projects`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-fde-role': 'observer' },
        body: JSON.stringify({ slug: 'blocked-proj', name: 'Blocked' }),
      })
      assert.equal(obsBlocked.status, 403)
      const obsJson = (await obsBlocked.json()) as { error: { code: string } }
      assert.equal(obsJson.error.code, 'RBAC_FORBIDDEN')

      // Gateway-context-only empId spoofing guard
      const spoofRes = await fetch(`${env.baseUrl}/api/fde/projects`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-fde-role': 'fde_engineer' },
        body: JSON.stringify({ slug: 'spoof-proj', name: 'Spoof', empId: 'fake_emp_001' }),
      })
      assert.equal(spoofRes.status, 403)
      const spoofJson = (await spoofRes.json()) as { error: { code: string } }
      assert.equal(spoofJson.error.code, 'GATEWAY_IDENTITY_SPOOF_BLOCKED')

      // Create + GET + PUT + Search/Paginate Project
      const createRes = await fetch(`${env.baseUrl}/api/fde/projects`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          slug: 'wealth-mgmt',
          name: '私行财富顾问',
          status: 'building',
          riskLevel: 'high',
          remarks: '一期试点',
        }),
      })
      assert.equal(createRes.status, 201)
      const { project } = (await createRes.json()) as { project: { id: string; status: string } }
      assert.equal(project.status, 'building')

      const putProj = await fetch(`${env.baseUrl}/api/fde/projects/${project.id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          status: 'staging',
          riskLevel: 'critical',
          workbenchEvalProjectId: 'wb_8798_wealth',
          remarks: '联调中',
        }),
      })
      assert.equal(putProj.status, 200)
      const updatedProj = (await putProj.json()) as {
        project: { status: string; risk_level: string; workbench_eval_project_id: string }
      }
      assert.equal(updatedProj.project.status, 'staging')
      assert.equal(updatedProj.project.risk_level, 'critical')
      assert.equal(updatedProj.project.workbench_eval_project_id, 'wb_8798_wealth')

      const searchRes = await fetch(`${env.baseUrl}/api/fde/projects?q=wealth&page=1&pageSize=10`)
      assert.equal(searchRes.status, 200)
      const searchJson = (await searchRes.json()) as { items: unknown[]; total: number }
      assert.equal(searchJson.total, 1)
      assert.equal(searchJson.items.length, 1)

      // LLM CRUD including embedding role
      const llmRes = await fetch(`${env.baseUrl}/api/fde/llm-profiles`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'BGE-M3 Intranet Embedding',
          role: 'embedding',
          provider: 'vllm',
          baseUrl: 'http://127.0.0.1:8088/v1',
          modelName: 'bge-m3',
          apiKey: 'sk-embed-1234',
        }),
      })
      assert.equal(llmRes.status, 201)
      const { profile } = (await llmRes.json()) as { profile: { id: string; role: string } }
      assert.equal(profile.role, 'embedding')

      const putLlm = await fetch(`${env.baseUrl}/api/fde/llm-profiles/${profile.id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'BGE-M3 Intranet Embedding v2' }),
      })
      assert.equal(putLlm.status, 200)

      const delLlm = await fetch(`${env.baseUrl}/api/fde/llm-profiles/${profile.id}`, {
        method: 'DELETE',
      })
      assert.equal(delLlm.status, 200)

      // Adapter CRUD + Production Lock RBAC
      const adpCreate = await fetch(`${env.baseUrl}/api/fde/projects/${project.id}/adapters`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          adapterType: 'bomp65',
          baseUrl: 'http://127.0.0.1:18080',
          adminJwt: 'tok-123',
          protectedDomains: ['ipc_mfg_dd'],
        }),
      })
      assert.equal(adpCreate.status, 201)
      const { adapter } = (await adpCreate.json()) as { adapter: { id: string } }

      // FDE engineer cannot deploy to prod; platform_admin can
      const engProdBlocked = await fetch(
        `${env.baseUrl}/api/fde/projects/${project.id}/adapters/${adapter.id}/sync`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-fde-role': 'fde_engineer' },
          body: JSON.stringify({ action: 'syncOntology', environment: 'prod', domainId: 'wealth_dw' }),
        },
      )
      assert.equal(engProdBlocked.status, 403)

      const putAdp = await fetch(
        `${env.baseUrl}/api/fde/projects/${project.id}/adapters/${adapter.id}`,
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ protectedDomains: ['ipc_mfg_dd', 'core_gl_ledger'] }),
        },
      )
      assert.equal(putAdp.status, 200)
      const putAdpJson = (await putAdp.json()) as { adapter: { protected_domains: string[] } }
      assert.deepEqual(putAdpJson.adapter.protected_domains, ['ipc_mfg_dd', 'core_gl_ledger'])

      const delAdp = await fetch(
        `${env.baseUrl}/api/fde/projects/${project.id}/adapters/${adapter.id}`,
        { method: 'DELETE' },
      )
      assert.equal(delAdp.status, 200)

      // Workspace Artifacts (arbitration) + invalid artifact rejected
      const artPut = await fetch(
        `${env.baseUrl}/api/fde/projects/${project.id}/artifacts/arbitration`,
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json', 'x-fde-role': 'biz_expert' },
          body: JSON.stringify({
            data: [{ field: 'aum_balance', primarySource: 'ECIF', cqrsMode: 'READ_ONLY' }],
          }),
        },
      )
      assert.equal(artPut.status, 200)

      const artGet = await fetch(
        `${env.baseUrl}/api/fde/projects/${project.id}/artifacts/arbitration`,
      )
      assert.equal(artGet.status, 200)
      const artJson = (await artGet.json()) as { exists: boolean; data: Array<{ field: string }> }
      assert.equal(artJson.exists, true)
      assert.equal(artJson.data[0]?.field, 'aum_balance')

      const badArt = await fetch(
        `${env.baseUrl}/api/fde/projects/${project.id}/artifacts/../../etc/passwd`,
      )
      assert.ok(badArt.status === 400 || badArt.status === 404)

      // Delete project
      const delProj = await fetch(`${env.baseUrl}/api/fde/projects/${project.id}`, {
        method: 'DELETE',
      })
      assert.equal(delProj.status, 200)
    } finally {
      await env.cleanup()
    }
  })

  it('deduplicates creation endpoints via Idempotency-Key and supports DifyAdapter test/sync/403 guard', async () => {
    const env = await startTestServer()
    try {
      // 1. Idempotent POST /api/fde/projects (header)
      const projKey = 'idem-proj-001'
      const p1 = await fetch(`${env.baseUrl}/api/fde/projects`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': projKey },
        body: JSON.stringify({ slug: 'dify-retail', name: 'Dify 零售项目' }),
      })
      assert.equal(p1.status, 201)
      assert.equal(p1.headers.get('x-idempotency-replayed'), 'false')
      const p1Json = (await p1.json()) as { project: { id: string } }

      const p2 = await fetch(`${env.baseUrl}/api/fde/projects`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': projKey },
        body: JSON.stringify({ slug: 'dify-retail', name: 'Dify 零售项目' }),
      })
      assert.equal(p2.status, 201)
      assert.equal(p2.headers.get('x-idempotency-replayed'), 'true')
      const p2Json = (await p2.json()) as { project: { id: string } }
      assert.equal(p2Json.project.id, p1Json.project.id)

      // 2. Idempotent POST /api/fde/llm-profiles (body idempotencyKey)
      const l1 = await fetch(`${env.baseUrl}/api/fde/llm-profiles`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: 'idem-llm-001',
          name: 'DeepSeek Fast',
          role: 'fast_tool',
          provider: 'vllm',
          baseUrl: 'http://127.0.0.1:8089/v1',
          modelName: 'deepseek-chat',
          apiKey: 'sk-test',
        }),
      })
      assert.equal(l1.status, 201)
      const l1Json = (await l1.json()) as { profile: { id: string } }

      const l2 = await fetch(`${env.baseUrl}/api/fde/llm-profiles`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: 'idem-llm-001',
          name: 'DeepSeek Fast',
          role: 'fast_tool',
          provider: 'vllm',
          baseUrl: 'http://127.0.0.1:8089/v1',
          modelName: 'deepseek-chat',
          apiKey: 'sk-test',
        }),
      })
      assert.equal(l2.status, 201)
      assert.equal(l2.headers.get('x-idempotency-replayed'), 'true')
      const l2Json = (await l2.json()) as { profile: { id: string } }
      assert.equal(l2Json.profile.id, l1Json.profile.id)

      // 3. Idempotent DifyAdapter creation + test + 403 redline guard + sync
      const a1 = await fetch(`${env.baseUrl}/api/fde/projects/${p1Json.project.id}/adapters`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'idem-dify-001' },
        body: JSON.stringify({
          adapterType: 'dify',
          baseUrl: 'http://127.0.0.1:19100',
          openApiToken: 'app-dify-token',
          protectedDomains: ['ipc_mfg_dd'],
        }),
      })
      assert.equal(a1.status, 201)
      const a1Json = (await a1.json()) as { adapter: { id: string; adapter_type: string } }
      assert.equal(a1Json.adapter.adapter_type, 'dify')

      const a2 = await fetch(`${env.baseUrl}/api/fde/projects/${p1Json.project.id}/adapters`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'idem-dify-001' },
        body: JSON.stringify({
          adapterType: 'dify',
          baseUrl: 'http://127.0.0.1:19100',
          openApiToken: 'app-dify-token',
          protectedDomains: ['ipc_mfg_dd'],
        }),
      })
      assert.equal(a2.status, 201)
      assert.equal(a2.headers.get('x-idempotency-replayed'), 'true')
      const a2Json = (await a2.json()) as { adapter: { id: string } }
      assert.equal(a2Json.adapter.id, a1Json.adapter.id)

      const difyTest = await fetch(
        `${env.baseUrl}/api/fde/projects/${p1Json.project.id}/adapters/${a1Json.adapter.id}/test`,
        { method: 'POST' },
      )
      assert.equal(difyTest.status, 200)
      const difyTestJson = (await difyTest.json()) as { adapterType: string; ok: boolean }
      assert.equal(difyTestJson.adapterType, 'dify')
      assert.equal(difyTestJson.ok, true)

      const difyBlocked = await fetch(
        `${env.baseUrl}/api/fde/projects/${p1Json.project.id}/adapters/${a1Json.adapter.id}/sync`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'syncOntology', domainId: 'ipc_mfg_dd' }),
        },
      )
      assert.equal(difyBlocked.status, 403)

      const difySynced = await fetch(
        `${env.baseUrl}/api/fde/projects/${p1Json.project.id}/adapters/${a1Json.adapter.id}/sync`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'syncOntology', domainId: 'dify_retail_dw', note: 'sync-v1' }),
        },
      )
      assert.equal(difySynced.status, 200)
      const difySyncedJson = (await difySynced.json()) as { adapterType: string; ok: boolean }
      assert.equal(difySyncedJson.adapterType, 'dify')
      assert.equal(difySyncedJson.ok, true)
    } finally {
      await env.cleanup()
    }
  })
})
