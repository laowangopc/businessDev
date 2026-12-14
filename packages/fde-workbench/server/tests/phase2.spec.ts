import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { EncryptedCredentialVault, FdeWorkbenchStore, type GateLevel } from '@deepseek-ai/dsh-fde-workbench-core'
import { runShadowReplay } from '@deepseek-ai/dsh-fde-workbench-eval-bridge'
import { OpenApiGenericAdapter, ProtectedDomainError } from '@deepseek-ai/dsh-fde-workbench-platform-adapters'
import { createFdeRequestHandler } from '../src/router.ts'

const tempDirs: string[] = []
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('FDE Workbench Phase 2', () => {
  it('supports declarative OpenApiGenericAdapter chatInvoke and enforces protectedDomains on write', async () => {
    const adapter = new OpenApiGenericAdapter({
      baseUrl: 'http://10.0.0.50:8080',
      bearerToken: 'tok-123',
      protectedDomains: ['ipc_mfg_dd'],
      mapping: {
        chatInvoke: {
          method: 'POST',
          path: '/v1/chat-messages',
          requestMap: { agentKey: 'inputs.agent', question: 'query' },
          responseMap: { answer: 'data.answer', runId: 'data.id' },
        },
        syncOntology: {
          method: 'POST',
          path: '/v1/ontology/sync',
        },
      },
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { inputs?: { agent?: string }; query?: string }
        expect(body.inputs?.agent).toBe('retail-bot')
        expect(body.query).toBe('查询AUM')
        return new Response(JSON.stringify({ data: { answer: '客户AUM为120万', id: 'run-99' } }), { status: 200 })
      },
    })

    expect(adapter.capabilities().chatInvoke).toBe(true)
    expect(adapter.capabilities().schemaSync).toBe(true)
    expect(adapter.capabilities().skillSync).toBe(false)

    const chat = await adapter.invokeChat({ agentKey: 'retail-bot', question: '查询AUM' })
    expect(chat.httpStatus).toBe(200)
    expect(chat.answer).toBe('客户AUM为120万')
    expect(chat.runId).toBe('run-99')

    await expect(adapter.syncOntology('ipc_mfg_dd', '', 'blocked')).rejects.toThrow(ProtectedDomainError)
  })

  it('computes exact L5 shadow replay P95 latency and token cost', async () => {
    const latencies = [100, 200, 300, 400, 500, 600, 700, 800, 900, 2500]
    const stats = await runShadowReplay({
      samples: latencies.map((ms, i) => ({ id: `s${i}`, question: `q${i}`, ms })),
      concurrency: 3,
      pricePer1kInput: 0.002,
      pricePer1kOutput: 0.006,
      invoke: async (sample) => {
        const idx = Number(sample.id.slice(1))
        return { ok: idx !== 9, elapsedMs: latencies[idx]!, inputTokens: 100, outputTokens: 50 }
      },
    })

    expect(stats.total).toBe(10)
    expect(stats.failed).toBe(1)
    expect(stats.p95Ms).toBe(2500)
    expect(stats.p50Ms).toBe(500)
    expect(stats.inputTokens).toBe(1000)
    expect(stats.outputTokens).toBe(500)
    expect(stats.estimatedCost).toBe(0.005)
  })

  it('enforces L0-L4 gated branch merge, safe rollback, diff clustering, and PRR export via HTTP', async () => {
    const dir = makeTempDir('fde-p2-http-')
    const store = new FdeWorkbenchStore(join(dir, 'fde.sqlite3'))
    const vault = new EncryptedCredentialVault({ vaultDir: join(dir, 'vault'), preferAes: true })
    const handler = createFdeRequestHandler({
      store,
      vault,
      workspacesRoot: join(dir, 'workspaces'),
      mode: 'dual',
    })

    const server = createServer((req, res) => {
      void handler(req, res)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

    try {
      const pRes = await fetch(`${base}/api/fde/projects`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug: 'npl-agent', name: '不良资产尽责认定' }),
      })
      const { project } = (await pRes.json()) as { project: { id: string; workspace_path: string } }

      // Create feature branch
      await fetch(`${base}/api/fde/projects/${project.id}/branches`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'feat/npl-v2' }),
      })

      // 1. Gated merge without L0-L4 -> must be blocked (422)
      const blockedMerge = await fetch(
        `${base}/api/fde/projects/${project.id}/branches/${encodeURIComponent('feat/npl-v2')}/gated-merge`,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) },
      )
      expect(blockedMerge.status).toBe(422)

      // Record all 5 gates passing on feat/npl-v2
      const levels: GateLevel[] = ['L0', 'L1', 'L2', 'L3', 'L4_SYNC']
      for (const lvl of levels) {
        store.recordGateRun({
          projectId: project.id,
          branchName: 'feat/npl-v2',
          gateLevel: lvl,
          passed: true,
          summary: { ok: true },
          reportPath: `report-${lvl}.json`,
        })
      }

      // 2. Gated merge now passes -> returns previousSnapshotSha
      const okMerge = await fetch(
        `${base}/api/fde/projects/${project.id}/branches/${encodeURIComponent('feat/npl-v2')}/gated-merge`,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) },
      )
      expect(okMerge.status).toBe(200)
      const mergeJson = (await okMerge.json()) as { merged: boolean; previousSnapshotSha: string }
      expect(mergeJson.merged).toBe(true)

      // 3. Safe rollback to previousSnapshotSha
      const rbRes = await fetch(`${base}/api/fde/projects/${project.id}/branches/rollback`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ snapshotSha: mergeJson.previousSnapshotSha }),
      })
      expect(rbRes.status).toBe(200)
      const rbJson = (await rbRes.json()) as { rolledBack: boolean }
      expect(rbJson.rolledBack).toBe(true)

      // 4. Staging diff clustering
      store.createStagingDiff({
        projectId: project.id,
        agentSlug: 'npl-main',
        skillSlug: 'npl-check',
        originalDraft: {},
        humanEdited: {},
        diffSummary: '逾期天数取数口径错误',
      })
      store.createStagingDiff({
        projectId: project.id,
        agentSlug: 'npl-main',
        skillSlug: 'npl-check',
        originalDraft: {},
        humanEdited: {},
        diffSummary: '工具调用超时未重试',
      })
      const clusterRes = await fetch(`${base}/api/fde/projects/${project.id}/staging-diffs/cluster`, {
        method: 'POST',
      })
      expect(clusterRes.status).toBe(200)
      const clusterJson = (await clusterRes.json()) as { clusterCount: number }
      expect(clusterJson.clusterCount).toBe(2)

      // 5. Export PRR report
      const prrRes = await fetch(`${base}/api/fde/projects/${project.id}/eval/export-prr`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ branchName: 'feat/npl-v2' }),
      })
      expect(prrRes.status).toBe(200)
      const prrJson = (await prrRes.json()) as { relativePath: string; digest: string }
      expect(prrJson.digest.length).toBe(64)
      expect(existsSync(join(project.workspace_path, prrJson.relativePath))).toBe(true)
    } finally {
      server.close()
      store.close()
    }
  })
})
