import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { EncryptedCredentialVault, FdeWorkbenchStore } from '@deepseek-ai/dsh-fde-workbench-core'
import {
  Bomp65Adapter,
  ProtectedDomainError,
  filterUtf8TextFiles,
} from '@deepseek-ai/dsh-fde-workbench-platform-adapters'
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

describe('FDE Workbench Sprint 2', () => {
  it('hard-blocks write operations on protected domains (e.g. ipc_mfg_dd)', async () => {
    const adapter = new Bomp65Adapter({
      baseUrl: 'http://10.0.0.20:8080',
      protectedDomains: ['ipc_mfg_dd'],
      fetchImpl: async () => {
        throw new Error('network should never be called for protected domain')
      },
    })

    await expect(adapter.syncOntology('ipc_mfg_dd', '/tmp/fake.zip', 'test')).rejects.toThrow(
      ProtectedDomainError,
    )
  })

  it('filters out non-UTF-8 binary files before skill packaging', () => {
    const dir = makeTempDir('fde-utf8-')
    writeFileSync(join(dir, 'SKILL.md'), '# Skill\n中文内容', 'utf8')
    writeFileSync(join(dir, 'binary.bin'), Buffer.from([0x00, 0xff, 0xfe, 0x01]))

    const res = filterUtf8TextFiles(dir)
    expect(res.included).toContain('SKILL.md')
    expect(res.skippedBinary).toContain('binary.bin')
  })

  it('runs data-probe, gen-recipes, script drift convergence, protected-domain 403, and offline export via HTTP', async () => {
    const dir = makeTempDir('fde-s2-http-')
    const store = new FdeWorkbenchStore(join(dir, 'fde.sqlite3'))
    const vault = new EncryptedCredentialVault({ vaultDir: join(dir, 'vault'), preferAes: true })
    const handler = createFdeRequestHandler({
      store,
      vault,
      workspacesRoot: join(dir, 'workspaces'),
      mode: 'fde',
    })

    const server = createServer((req, res) => {
      void handler(req, res)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

    try {
      // Create project
      const pRes = await fetch(`${base}/api/fde/projects`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug: 'corp-credit', name: '对公授信智能体' }),
      })
      const { project } = (await pRes.json()) as { project: { id: string; workspace_path: string } }

      // 1. Data probe
      const dpRes = await fetch(`${base}/api/fde/projects/${project.id}/data-probe`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sourceName: 'dws_cust_sample',
          tables: {
            dws_cust: [
              { cust_id: 'C001', aum: 120000, risk_lvl: null },
              { cust_id: 'C002', aum: 85000, risk_lvl: null },
            ],
          },
        }),
      })
      expect(dpRes.status).toBe(200)
      const dpJson = (await dpRes.json()) as { snapshot: { tables: Array<{ primaryKeyCandidate: string }> } }
      expect(dpJson.snapshot.tables[0]?.primaryKeyCandidate).toBe('cust_id')
      expect(existsSync(join(project.workspace_path, 'data-profile/gap_analysis.md'))).toBe(true)

      // 2. Generate query-recipes.yaml from ontology_schema.json
      const schemaDir = join(project.workspace_path, 'ontology', 'corp_credit_dw', 'schema')
      mkdirSync(schemaDir, { recursive: true })
      writeFileSync(
        join(schemaDir, 'ontology_schema.json'),
        JSON.stringify({
          objectTypes: [
            {
              id: 'Customer',
              tableName: 'dws_cust',
              properties: [
                { name: 'cust_id', materialized: true },
                { name: 'aum', materialized: true },
                { name: 'virtual_calc', materialized: false },
              ],
            },
          ],
        }),
        'utf8',
      )

      const recRes = await fetch(`${base}/api/fde/projects/${project.id}/ontology/gen-recipes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ domainId: 'corp_credit_dw', skillSlug: 'cust-360' }),
      })
      expect(recRes.status).toBe(200)
      const recJson = (await recRes.json()) as { outputPath: string; yaml: string }
      expect(recJson.yaml).toContain('cust_id')
      expect(recJson.yaml).not.toContain('virtual_calc')
      expect(existsSync(recJson.outputPath)).toBe(true)

      // 3. Shared script drift detection & convergence
      writeFileSync(join(project.workspace_path, 'skills', '_shared', 'ontology_client.py'), '# v2 canonical\n', 'utf8')
      const skillScriptsDir = join(project.workspace_path, 'skills', 'cust-360', 'scripts')
      mkdirSync(skillScriptsDir, { recursive: true })
      writeFileSync(join(skillScriptsDir, 'ontology_client.py'), '# v1 drifted\n', 'utf8')

      const convRes = await fetch(`${base}/api/fde/projects/${project.id}/skills/converge-scripts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      })
      expect(convRes.status).toBe(200)
      const convJson = (await convRes.json()) as { syncedFiles: string[]; report: { driftCount: number } }
      expect(convJson.syncedFiles.length).toBe(1)
      expect(convJson.report.driftCount).toBe(0)
      expect(readFileSync(join(skillScriptsDir, 'ontology_client.py'), 'utf8')).toBe('# v2 canonical\n')

      // 4. Register BOMP adapter with protectedDomains and verify 403 interception
      const adRes = await fetch(`${base}/api/fde/projects/${project.id}/adapters`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          adapterType: 'bomp65',
          baseUrl: 'http://10.0.0.20:8080',
          protectedDomains: ['ipc_mfg_dd'],
        }),
      })
      expect(adRes.status).toBe(201)
      const { adapter } = (await adRes.json()) as { adapter: { id: string } }

      const blockedRes = await fetch(`${base}/api/fde/projects/${project.id}/adapters/${adapter.id}/sync`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'syncOntology', domainId: 'ipc_mfg_dd' }),
      })
      expect(blockedRes.status).toBe(403)

      // 5. Offline bundle export
      const offlineRes = await fetch(`${base}/api/fde/projects/${project.id}/adapters/${adapter.id}/sync`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'exportOffline' }),
      })
      expect(offlineRes.status).toBe(200)
      const offlineJson = (await offlineRes.json()) as { ok: boolean; manifestPath: string }
      expect(offlineJson.ok).toBe(true)
      expect(existsSync(offlineJson.manifestPath)).toBe(true)
    } finally {
      server.close()
      store.close()
    }
  })
})
