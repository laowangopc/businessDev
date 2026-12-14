import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import {
  Bomp65Adapter,
  DifyAdapter,
  OfflineBundleAdapter,
  OpenApiGenericAdapter,
  ProtectedDomainError,
  filterUtf8TextFiles,
} from './index.ts'

describe('packages/fde-workbench/platform-adapters', () => {
  it('hard-blocks writes targeting protected domains (ipc_mfg_dd) before any network call', async () => {
    let networkCalled = false
    const adapter = new Bomp65Adapter({
      baseUrl: 'http://127.0.0.1:8080',
      protectedDomains: ['ipc_mfg_dd'],
      fetchImpl: async () => {
        networkCalled = true
        return new Response('{}', { status: 200 })
      },
    })

    await assert.rejects(
      () => adapter.syncOntology('ipc_mfg_dd', '', 'forbidden write'),
      (err: unknown) =>
        err instanceof ProtectedDomainError &&
        err.code === 'PROTECTED_DOMAIN_WRITE_BLOCKED' &&
        err.domainId === 'ipc_mfg_dd',
    )
    assert.equal(networkCalled, false, 'protected domain check must block BEFORE fetchImpl')
  })

  it('filters out binary / non-UTF-8 files and follows BOMP 6.5 draft->update->active agent upsert flow', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fde-skill-utf8-'))
    try {
      writeFileSync(join(dir, 'SKILL.md'), '# Retail Skill\n', 'utf8')
      writeFileSync(join(dir, 'binary.bin'), Buffer.from([0x00, 0xff, 0xfe, 0x01]))
      mkdirSync(join(dir, '__pycache__'), { recursive: true })
      writeFileSync(join(dir, '__pycache__', 'mod.pyc'), Buffer.from([0x00, 0x01]))

      const filtered = filterUtf8TextFiles(dir)
      assert.deepEqual(filtered.included, ['SKILL.md'])
      assert.deepEqual(filtered.skippedBinary, ['binary.bin'])

      const patchBodies: Array<Record<string, unknown>> = []
      const adapter = new Bomp65Adapter({
        baseUrl: 'http://127.0.0.1:8080',
        adminJwt: 'jwt-demo',
        fetchImpl: async (url, init) => {
          if (String(url).includes('/api/experts/') && init?.method === 'PATCH') {
            patchBodies.push(JSON.parse(String(init.body)))
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 })
        },
      })

      const syncSkillRes = await adapter.syncSkill('retail-skill', '', {
        label: 'Retail Skill',
        category: 'banking',
        version: '1.0.0',
        ontoDeps: ['retail_crm_dw'],
        skillDir: dir,
      })
      assert.equal(syncSkillRes.ok, true)
      assert.equal(syncSkillRes.includedCount, 1)
      assert.deepEqual(syncSkillRes.skippedBinary, ['binary.bin'])

      await adapter.upsertAgent({
        key: 'retail-agent',
        name: '零售顾问',
        prompt: '严格遵循本体',
        caps: ['retail-skill'],
        tools: ['ont_query'],
        model: 'deepseek-chat',
        status: 'active',
      })
      assert.equal(patchBodies.length, 3)
      assert.equal(patchBodies[0]?.status, 'draft')
      assert.equal(patchBodies[1]?.name, '零售顾问')
      assert.equal(patchBodies[2]?.status, 'active')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('maps dot-path payloads and enforces protected domains in OpenApiGenericAdapter and OfflineBundleAdapter', async () => {
    let capturedPayload: Record<string, unknown> = {}
    const generic = new OpenApiGenericAdapter({
      baseUrl: 'http://127.0.0.1:9000',
      bearerToken: 'tok-generic',
      protectedDomains: ['ipc_mfg_dd'],
      mapping: {
        syncOntology: {
          method: 'POST',
          path: '/v1/ont/sync',
          requestMap: { domainId: 'meta.domain', note: 'meta.comment' },
          responseMap: { version: 'result.ver' },
        },
        chatInvoke: {
          method: 'POST',
          path: '/v1/chat',
          requestMap: { agentKey: 'bot', question: 'input.text' },
          responseMap: { answer: 'output.reply', runId: 'trace.id' },
        },
      },
      fetchImpl: async (url, init) => {
        capturedPayload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        if (String(url).endsWith('/v1/ont/sync')) {
          return new Response(JSON.stringify({ result: { ver: 'v2.4' } }), { status: 200 })
        }
        return new Response(JSON.stringify({ output: { reply: '已核验' }, trace: { id: 'run-99' } }), {
          status: 200,
        })
      },
    })

    await assert.rejects(() => generic.syncOntology('ipc_mfg_dd', '', 'blocked'), ProtectedDomainError)

    const synced = await generic.syncOntology('retail_crm_dw', '', 'release-1')
    assert.equal(synced.ok, true)
    assert.equal(synced.version, 'v2.4')
    assert.deepEqual(capturedPayload, { meta: { domain: 'retail_crm_dw', comment: 'release-1' } })

    const chat = await generic.invokeChat({ agentKey: 'crm-bot', question: '查AUM' })
    assert.equal(chat.answer, '已核验')
    assert.equal(chat.runId, 'run-99')

    const dir = mkdtempSync(join(tmpdir(), 'fde-offline-test-'))
    try {
      const offline = new OfflineBundleAdapter({ workspacePath: dir, protectedDomains: ['ipc_mfg_dd'] })
      const outDir = join(dir, 'out')
      const exported = await offline.exportOfflineBundle(outDir)
      assert.ok(existsSync(exported.manifestPath))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('enforces protectedDomains and maps Dify v1 REST endpoints in DifyAdapter', async () => {
    const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = []
    const dify = new DifyAdapter({
      baseUrl: 'http://127.0.0.1:9100',
      apiKey: 'app-dify-secret',
      protectedDomains: ['ipc_mfg_dd'],
      fetchImpl: async (url, init) => {
        const u = String(url)
        const parsedBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined
        calls.push({ url: u, method: init?.method ?? 'GET', ...(parsedBody ? { body: parsedBody } : {}) })
        if (u.endsWith('/v1/datasets')) {
          return new Response(JSON.stringify({ data: [], score: 98 }), { status: 200 })
        }
        if (u.endsWith('/v1/datasets/import')) {
          return new Response(JSON.stringify({ ok: true, batch: 'dify-b-01' }), { status: 200 })
        }
        if (u.endsWith('/v1/apps/publish')) {
          return new Response(JSON.stringify({ ok: true, app_id: 'dify-app-retail' }), { status: 200 })
        }
        if (u.endsWith('/v1/chat-messages')) {
          return new Response(JSON.stringify({ answer: 'Dify 应答完成', message_id: 'msg_778' }), { status: 200 })
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      },
    })

    // Protected domain write must be blocked BEFORE fetch
    await assert.rejects(() => dify.syncOntology('ipc_mfg_dd', '', 'blocked'), ProtectedDomainError)
    assert.equal(calls.length, 0)

    const conn = await dify.testConnection()
    assert.equal(conn.ok, true)

    const synced = await dify.syncOntology('retail_crm_dw', '', 'release-dify-1')
    assert.equal(synced.ok, true)
    assert.equal(synced.version, 'dify-b-01')

    const app = await dify.upsertAgent({
      key: 'retail-dify-agent',
      name: '零售 Dify 顾问',
      prompt: '严格基于本体字段作答',
      caps: ['customer-segment'],
      tools: ['ont_query'],
      model: 'deepseek-chat',
      status: 'active',
    })
    assert.equal(app.key, 'dify-app-retail')

    const chat = await dify.invokeChat({ agentKey: 'retail-dify-agent', question: '查 VIP 客户数' })
    assert.equal(chat.httpStatus, 200)
    assert.equal(chat.answer, 'Dify 应答完成')
    assert.equal(chat.runId, 'msg_778')
  })
})
