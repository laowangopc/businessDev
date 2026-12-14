import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { EncryptedCredentialVault, FdeWorkbenchStore } from '@deepseek-ai/dsh-fde-workbench-core'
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

describe('FDE Workbench Sprint 3', () => {
  it('bridges to 8798 eval workbench, enforces draft=true baselines, and extracts staging diffs into tacit_rules.yaml', async () => {
    const dir = makeTempDir('fde-s3-')
    const store = new FdeWorkbenchStore(join(dir, 'fde.sqlite3'))
    const vault = new EncryptedCredentialVault({ vaultDir: join(dir, 'vault'), preferAes: true })
    const calls: string[] = []

    const handler = createFdeRequestHandler({
      store,
      vault,
      workspacesRoot: join(dir, 'workspaces'),
      mode: 'dual',
      fetchImpl: async (input, init) => {
        const url = String(input)
        calls.push(`${init?.method ?? 'GET'} ${url}`)
        if (url.endsWith('/api/health')) {
          return new Response(JSON.stringify({ status: 'ok' }), { status: 200 })
        }
        if (url.includes('/cases/import')) {
          const payload = JSON.parse(String(init?.body ?? '{}')) as {
            schemaVersion: string
            cases: Array<{ draft: boolean }>
          }
          expect(payload.schemaVersion).toBe('agent-baselines/v1')
          expect(payload.cases[0]?.draft).toBe(true)
          return new Response(JSON.stringify({ imported: payload.cases.length }), { status: 200 })
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      },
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
        body: JSON.stringify({ slug: 'wealth-mgmt', name: '财富管理智能体', workbenchEvalProjectId: 'eval-p1' }),
      })
      const { project } = (await pRes.json()) as { project: { id: string; workspace_path: string } }

      // Seed golden dataset
      writeFileSync(
        join(project.workspace_path, 'evals', 'golden-dataset.json'),
        JSON.stringify({ cases: [{ id: 'c1', split: 'regression', question: '查询客户 C001 综合 AUM' }] }),
        'utf8',
      )

      // 1. Push agent-baselines/v1 to 8798
      const pushRes = await fetch(`${base}/api/fde/projects/${project.id}/eval/push-workbench`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ agentId: 'agent-wealth-1' }),
      })
      expect(pushRes.status).toBe(200)
      const pushJson = (await pushRes.json()) as { pushed: boolean }
      expect(pushJson.pushed).toBe(true)

      // 2. Workbench summary
      const sumRes = await fetch(`${base}/api/fde/projects/${project.id}/eval/workbench-summary`)
      expect(sumRes.status).toBe(200)
      const sumJson = (await sumRes.json()) as { workbenchHealth: { ok: boolean } }
      expect(sumJson.workbenchHealth.ok).toBe(true)

      // 3. Staging diff -> tacit_rules.yaml extraction
      const diffRes = await fetch(`${base}/api/fde/projects/${project.id}/staging-diffs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          agentSlug: 'wealth-agent',
          skillSlug: 'cust-aum',
          originalDraft: { aum: 100 },
          humanEdited: { aum: 120 },
          diffSummary: '活期余额口径应以手机银行实时接口为准',
        }),
      })
      expect(diffRes.status).toBe(201)

      const extRes = await fetch(`${base}/api/fde/projects/${project.id}/staging-diffs/extract`, {
        method: 'POST',
      })
      expect(extRes.status).toBe(200)
      const extJson = (await extRes.json()) as { extractedCount: number }
      expect(extJson.extractedCount).toBe(1)
      expect(readFileSync(join(project.workspace_path, 'spec', 'tacit_rules.yaml'), 'utf8')).toContain(
        '活期余额口径应以手机银行实时接口为准',
      )
    } finally {
      server.close()
      store.close()
    }
  })
})
