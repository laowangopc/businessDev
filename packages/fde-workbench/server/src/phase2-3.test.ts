import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import {
  EncryptedCredentialVault,
  FdeWorkbenchStore,
  TOTAL_BANK_SKILL_TEMPLATES,
} from '@deepseek-ai/dsh-fde-workbench-core'
import { createFdeRequestHandler } from './router.ts'

async function startTestFdeServer() {
  const root = mkdtempSync(join(tmpdir(), 'fde-p23-test-'))
  const store = new FdeWorkbenchStore(join(root, 'fde.sqlite3'))
  const vault = new EncryptedCredentialVault({ vaultDir: join(root, 'vault'), preferAes: true })
  const workspacesRoot = join(root, 'workspaces')
  const handler = createFdeRequestHandler({
    store,
    vault,
    workspacesRoot,
    mode: 'dual',
  })
  const server = createServer((req, res) => {
    void handler(req, res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as { port: number }
  const baseUrl = `http://127.0.0.1:${addr.port}`
  return {
    root,
    store,
    baseUrl,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()))
      store.close()
      rmSync(root, { recursive: true, force: true })
    },
  }
}

describe('Phase 2 & Phase 3 full-stack capabilities', () => {
  it('exports signed PRR in Markdown, Word (.docx OOXML ZIP), and PDF 1.4 formats', async () => {
    const env = await startTestFdeServer()
    try {
      const projRes = await fetch(`${env.baseUrl}/api/fde/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'prr-bank', name: 'PRR 签发银行项目' }),
      })
      const { project } = (await projRes.json()) as { project: { id: string } }

      // DOCX export
      const docxRes = await fetch(`${env.baseUrl}/api/fde/projects/${project.id}/eval/export-prr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format: 'docx' }),
      })
      assert.equal(docxRes.status, 200)
      const docxJson = (await docxRes.json()) as {
        format: string
        filename: string
        mimeType: string
        digest: string
        contentBase64: string
      }
      assert.equal(docxJson.format, 'docx')
      assert.ok(docxJson.filename.endsWith('.docx'))
      assert.equal(docxJson.digest.length, 64)
      const docxBuf = Buffer.from(docxJson.contentBase64, 'base64')
      // ZIP local file header signature PK\x03\x04
      assert.equal(docxBuf[0], 0x50)
      assert.equal(docxBuf[1], 0x4b)
      assert.equal(docxBuf[2], 0x03)
      assert.equal(docxBuf[3], 0x04)
      assert.ok(docxBuf.toString('latin1').includes('word/document.xml'))

      // PDF export
      const pdfRes = await fetch(`${env.baseUrl}/api/fde/projects/${project.id}/eval/export-prr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format: 'pdf' }),
      })
      assert.equal(pdfRes.status, 200)
      const pdfJson = (await pdfRes.json()) as {
        format: string
        filename: string
        digest: string
        contentBase64: string
      }
      assert.equal(pdfJson.format, 'pdf')
      assert.ok(pdfJson.filename.endsWith('.pdf'))
      const pdfStr = Buffer.from(pdfJson.contentBase64, 'base64').toString('latin1')
      assert.ok(pdfStr.startsWith('%PDF-1.4'))
      assert.ok(pdfStr.includes('%%EOF'))
    } finally {
      await env.close()
    }
  })

  it('enforces L0-L4 gated branch merge and supports non-destructive Git snapshot rollback', async () => {
    const env = await startTestFdeServer()
    try {
      const projRes = await fetch(`${env.baseUrl}/api/fde/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'gate-bank', name: '分支门禁验证项目' }),
      })
      const { project } = (await projRes.json()) as { project: { id: string } }

      // Create & checkout feature branch
      const checkoutRes = await fetch(`${env.baseUrl}/api/fde/projects/${project.id}/branches/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'staging', createIfMissing: true }),
      })
      assert.equal(checkoutRes.status, 200)

      // Without L0-L4 gates, gated-merge must be rejected (422)
      const blocked = await fetch(
        `${env.baseUrl}/api/fde/projects/${project.id}/branches/staging/gated-merge`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetBranch: 'main' }),
        },
      )
      assert.equal(blocked.status, 422)

      // Record all 5 required passing gates for staging
      for (const level of ['L0', 'L1', 'L2', 'L3', 'L4_SYNC'] as const) {
        env.store.recordGateRun({
          projectId: project.id,
          branchName: 'staging',
          gateLevel: level,
          passed: true,
          summary: { ok: true },
        })
      }

      const gateCheck = await fetch(
        `${env.baseUrl}/api/fde/projects/${project.id}/branches/staging/gate-check`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
      )
      const gateJson = (await gateCheck.json()) as { allPassed: boolean }
      assert.equal(gateJson.allPassed, true)

      const mergedRes = await fetch(
        `${env.baseUrl}/api/fde/projects/${project.id}/branches/staging/gated-merge`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetBranch: 'main' }),
        },
      )
      assert.equal(mergedRes.status, 200)
      const mergedJson = (await mergedRes.json()) as {
        merged: boolean
        previousSnapshotSha: string
      }
      assert.equal(mergedJson.merged, true)

      const snapsRes = await fetch(`${env.baseUrl}/api/fde/projects/${project.id}/branches/snapshots`)
      assert.equal(snapsRes.status, 200)
      const snapsJson = (await snapsRes.json()) as { snapshots: Array<{ sha: string }> }
      assert.ok(snapsJson.snapshots.length >= 1)

      const rollbackRes = await fetch(`${env.baseUrl}/api/fde/projects/${project.id}/branches/rollback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          snapshotSha: mergedJson.previousSnapshotSha,
          targetBranch: 'main',
        }),
      })
      assert.equal(rollbackRes.status, 200)
      const rbJson = (await rollbackRes.json()) as { rolledBack: boolean }
      assert.equal(rbJson.rolledBack, true)
    } finally {
      await env.close()
    }
  })

  it('serves 35 banking Skill templates with selective tailoring and manages Cross-Project Asset Version Center >= 50% reuse', async () => {
    const env = await startTestFdeServer()
    try {
      assert.equal(TOTAL_BANK_SKILL_TEMPLATES, 35)

      const tplRes = await fetch(`${env.baseUrl}/api/fde/templates`)
      assert.equal(tplRes.status, 200)
      const tplJson = (await tplRes.json()) as {
        totalSkills: number
        templates: Array<{ id: string; wideTables: unknown[]; starterSkills: unknown[] }>
      }
      assert.equal(tplJson.totalSkills, 35)
      assert.equal(tplJson.templates.length, 4)
      assert.ok(tplJson.templates.every((t) => t.wideTables.length >= 2))

      // Create 2 bank projects and tailor templates
      const p1 = (
        (await (
          await fetch(`${env.baseUrl}/api/fde/projects`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ slug: 'bank-a-retail', name: 'A行零售CRM' }),
          })
        ).json()) as { project: { id: string; workspace_path: string } }
      ).project
      const p2 = (
        (await (
          await fetch(`${env.baseUrl}/api/fde/projects`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ slug: 'bank-b-ecif', name: 'B行ECIF宽表' }),
          })
        ).json()) as { project: { id: string; workspace_path: string } }
      ).project

      // Selective tailoring: pick only 2 skills out of 10 in retail_crm
      const applyRes = await fetch(`${env.baseUrl}/api/fde/projects/${p1.id}/apply-template`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          templateId: 'retail_crm',
          selectedSkillSlugs: ['segment-review', 'consent-guard'],
        }),
      })
      assert.equal(applyRes.status, 200)
      const applyJson = (await applyRes.json()) as {
        selectedSkills: Array<{ slug: string }>
        generatedFiles: string[]
      }
      assert.equal(applyJson.selectedSkills.length, 2)
      assert.ok(
        existsSync(join(p1.workspace_path, 'ontology', 'retail_crm_dw', 'schema', 'wide_table_contracts.yaml')),
      )
      assert.ok(existsSync(join(p1.workspace_path, 'skills', 'consent-guard', 'SKILL.md')))
      assert.ok(!existsSync(join(p1.workspace_path, 'skills', 'churn-warning', 'SKILL.md')))

      // Apply full ecif_dws to p2
      await fetch(`${env.baseUrl}/api/fde/projects/${p2.id}/apply-template`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ templateId: 'ecif_dws' }),
      })

      // Sync all canonical _shared scripts across both projects
      const syncRes = await fetch(`${env.baseUrl}/api/fde/asset-center/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      assert.equal(syncRes.status, 200)
      const syncJson = (await syncRes.json()) as {
        syncedFiles: unknown[]
        summary: { reuseRatePct: number; meetsReuseTarget: boolean }
      }
      assert.equal(syncJson.syncedFiles.length, 10) // 5 scripts x 2 projects
      assert.equal(syncJson.summary.meetsReuseTarget, true)
      assert.ok(syncJson.summary.reuseRatePct >= 50)
      assert.ok(
        readFileSync(join(p1.workspace_path, 'skills', '_shared', 'pii_masker.py'), 'utf8').includes(
          'mask_pii_text',
        ),
      )

      // Publish new version of ontology_client.py and verify projects become outdated until re-synced
      const pubRes = await fetch(`${env.baseUrl}/api/fde/asset-center/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assetId: 'shared-ontology-client',
          changelogNote: 'add strict timeout guard',
        }),
      })
      assert.equal(pubRes.status, 200)
      const pubJson = (await pubRes.json()) as {
        asset: { version: string }
        summary: { assets: Array<{ id: string; outdatedCount: number }> }
      }
      assert.equal(pubJson.asset.version, 'v1.5.0')
      const ontAsset = pubJson.summary.assets.find((a) => a.id === 'shared-ontology-client')
      assert.equal(ontAsset?.outdatedCount, 2)
    } finally {
      await env.close()
    }
  })
})
