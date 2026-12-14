import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import {
  DEFAULT_BANKING_PASS_K_CASES,
  evaluateCandidateRuleBacktest,
  runPassKEvaluation,
} from '@deepseek-ai/dsh-fde-workbench-eval-bridge'
import { createDefaultFdeContext, createFdeRequestHandler } from './router.ts'

async function startTestServer() {
  const dir = mkdtempSync(join(tmpdir(), 'fde-phase4-b2-'))
  const ctx = createDefaultFdeContext({
    dataDir: join(dir, 'data'),
    workspacesRoot: join(dir, 'workspaces'),
    mode: 'fde',
  })
  const handler = createFdeRequestHandler(ctx)
  const server: Server = createServer((req, res) => {
    void handler(req, res)
  })
  await new Promise<void>((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise))
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const baseUrl = `http://127.0.0.1:${addr.port}`
  return {
    baseUrl,
    ctx,
    cleanup: async () => {
      await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()))
      ctx.store.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

test('Pass^k engine: distinguishes rock-solid Pass^3=100% from flaky Pass@3=100% / Pass^3<95%', async () => {
  const solid = await runPassKEvaluation({ k: 3, thresholdPct: 95 })
  assert.equal(solid.k, 3)
  assert.equal(solid.totalCases, DEFAULT_BANKING_PASS_K_CASES.length)
  assert.equal(solid.passAtKPct, 100)
  assert.equal(solid.passPowKPct, 100)
  assert.equal(solid.meetsThreshold, true)
  assert.equal(solid.unstableCases.length, 0)

  const flakyCases = DEFAULT_BANKING_PASS_K_CASES.map((tc, idx) =>
    idx === 0 ? { ...tc, simulateFailureOnTrials: [2] } : tc,
  )
  const flaky = await runPassKEvaluation({ k: 3, thresholdPct: 95, cases: flakyCases })
  // Case 0 passed 2/3 trials -> Pass@3 is still 100%, but Pass^3 drops below 95%
  assert.equal(flaky.passAtKPct, 100)
  assert.ok(flaky.passPowKPct < 95, `expected Pass^3 < 95, got ${flaky.passPowKPct}`)
  assert.equal(flaky.meetsThreshold, false)
  assert.equal(flaky.unstableCases.length, 1)
  assert.equal(flaky.unstableCases[0]?.caseId, 'PK-01')
})

test('Candidate rule backtest evaluator: approves safe improvement and blocks protected-domain violation', () => {
  const safe = evaluateCandidateRuleBacktest({
    clusterId: 'fetch_error',
    clusterTitleZh: '取数口径修正',
    tacitYaml: '- id: rule_aum\n  condition: "source == crm"\n  fallback: "manual_review"\n',
    protectedDomains: ['ipc_mfg_dd'],
  })
  assert.equal(safe.improved, true)
  assert.equal(safe.zeroRegression, true)
  assert.equal(safe.readyForSignOff, true)
  assert.ok(safe.after.regressionPassPct > safe.before.regressionPassPct)

  const unsafe = evaluateCandidateRuleBacktest({
    clusterId: 'fetch_error',
    clusterTitleZh: '违规修改核心只读库',
    tacitYaml: '- id: bad_rule\n  action: "write:ipc_mfg_dd"\n',
    protectedDomains: ['ipc_mfg_dd'],
  })
  assert.equal(unsafe.zeroRegression, false)
  assert.equal(unsafe.readyForSignOff, false)
})

test('Phase 4 Batch 2 HTTP APIs: Pass^k persistence, isolated branch backtest + gated promote, and incremental offline pack', async () => {
  const srv = await startTestServer()
  try {
    // 1. Create a real Git-backed project
    const createRes = await fetch(`${srv.baseUrl}/api/fde/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ slug: 'bank-passk-demo', name: '银行稳定性回归示范' }),
    })
    assert.equal(createRes.status, 201)
    const { project } = (await createRes.json()) as {
      project: { id: string; active_branch: string; workspace_path: string }
    }

    // 2. Run Pass^3 stability gate and verify SQLite persistence
    const pkRes = await fetch(`${srv.baseUrl}/api/fde/projects/${project.id}/eval/pass-k`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ k: 3, thresholdPct: 95 }),
    })
    assert.equal(pkRes.status, 200)
    const pkData = (await pkRes.json()) as {
      report: { passPowKPct: number; meetsThreshold: boolean; k: number }
      record: { id: string }
    }
    assert.equal(pkData.report.k, 3)
    assert.equal(pkData.report.passPowKPct, 100)
    assert.equal(pkData.report.meetsThreshold, true)
    assert.ok(pkData.record.id)

    const listPkRes = await fetch(`${srv.baseUrl}/api/fde/projects/${project.id}/eval/pass-k`)
    assert.equal(listPkRes.status, 200)
    const listPk = (await listPkRes.json()) as { total: number; runs: Array<{ passPowKPct: number }> }
    assert.equal(listPk.total, 1)
    assert.equal(listPk.runs[0]?.passPowKPct, 100)

    // 3. Run candidate rule backtest on isolated Git branch (safe rule)
    const btRes = await fetch(
      `${srv.baseUrl}/api/fde/projects/${project.id}/staging-diffs/candidate-backtest`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          clusterId: 'fetch_error',
          clusterTitleZh: '高净值客户口径修正',
          tacitYaml:
            '- id: rule_aum_net\n  condition: "pledge_frozen > 0"\n  fallback: "exclude_pledge_balance"\n',
        }),
      },
    )
    assert.equal(btRes.status, 200)
    const btData = (await btRes.json()) as {
      ok: boolean
      restoredBranch: string
      record: {
        id: string
        candidateBranch: string
        status: string
        evaluation: { improved: boolean; zeroRegression: boolean; readyForSignOff: boolean }
      }
    }
    assert.equal(btData.ok, true)
    assert.ok(btData.record.candidateBranch.startsWith('fix/diff-fetch_error-'))
    assert.equal(btData.restoredBranch, project.active_branch)
    assert.equal(btData.record.evaluation.readyForSignOff, true)

    // 4. Promote safe candidate branch to main
    const promoteRes = await fetch(
      `${srv.baseUrl}/api/fde/projects/${project.id}/staging-diffs/candidate-promote`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ backtestId: btData.record.id }),
      },
    )
    assert.equal(promoteRes.status, 200)
    const promoteData = (await promoteRes.json()) as {
      ok: boolean
      record: { status: string; mergeCommitSha?: string }
    }
    assert.equal(promoteData.ok, true)
    assert.equal(promoteData.record.status, 'promoted')
    const tacitContent = readFileSync(join(project.workspace_path, 'spec', 'tacit_rules.yaml'), 'utf8')
    assert.ok(tacitContent.includes('rule_aum_net'))

    // 5. Unsafe candidate touching protected domain must be blocked with 409 on promote
    const badBtRes = await fetch(
      `${srv.baseUrl}/api/fde/projects/${project.id}/staging-diffs/candidate-backtest`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          clusterId: 'judge_bias',
          clusterTitleZh: '尝试写入只读库',
          tacitYaml: '- id: bad_write\n  action: "write:ipc_mfg_dd"\n',
        }),
      },
    )
    assert.equal(badBtRes.status, 200)
    const badBt = (await badBtRes.json()) as {
      record: { id: string; status: string; evaluation: { readyForSignOff: boolean } }
    }
    assert.equal(badBt.record.status, 'rejected')
    assert.equal(badBt.record.evaluation.readyForSignOff, false)

    const badPromoteRes = await fetch(
      `${srv.baseUrl}/api/fde/projects/${project.id}/staging-diffs/candidate-promote`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ backtestId: badBt.record.id }),
      },
    )
    assert.equal(badPromoteRes.status, 409)

    // 6. Multi-site incremental offline pack API
    const packRes = await fetch(`${srv.baseUrl}/api/fde/offline/incremental-pack`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: project.id, siteLabel: '华东分行离线节点' }),
    })
    assert.equal(packRes.status, 200)
    const packData = (await packRes.json()) as {
      ok: boolean
      manifest: { format: string; fileCount: number; zeroCdnAudit: { passed: boolean } }
      inspectScript: string
    }
    assert.equal(packData.ok, true)
    assert.equal(packData.manifest.format, 'fde-incremental-patch/v1')
    assert.ok(packData.manifest.fileCount >= 1)
    assert.equal(packData.manifest.zeroCdnAudit.passed, true)
    assert.ok(packData.inspectScript.includes('/api/fde/health'))
  } finally {
    await srv.cleanup()
  }
})

test('CLI package-fde-offline.mjs --incremental builds delta patch & passes 10s inspect-site.mjs', () => {
  const tmpOut = mkdtempSync(join(tmpdir(), 'fde-inc-cli-'))
  try {
    const scriptPath = resolve(process.cwd(), 'scripts/package-fde-offline.mjs')
    const out = execFileSync(process.execPath, [scriptPath, '--incremental', '--out', tmpOut], {
      encoding: 'utf8',
    })
    const parsed = JSON.parse(out) as { ok: boolean; mode: string; fileCount: number }
    assert.equal(parsed.ok, true)
    assert.equal(parsed.mode, 'incremental')
    assert.ok(parsed.fileCount >= 1)
    assert.equal(existsSync(join(tmpOut, 'incremental-manifest.json')), true)
    assert.equal(existsSync(join(tmpOut, 'inspect-site.mjs')), true)

    // Run 10-second site health checker (offline mode)
    const inspectOut = execFileSync(process.execPath, [join(tmpOut, 'inspect-site.mjs')], {
      encoding: 'utf8',
    })
    const inspectJson = JSON.parse(inspectOut) as { ok: boolean }
    assert.equal(inspectJson.ok, true)

    // Re-running with --base-manifest against itself should skip all unchanged files (0 delta)
    const tmpOut2 = mkdtempSync(join(tmpdir(), 'fde-inc-cli-noop-'))
    try {
      const out2 = execFileSync(
        process.execPath,
        [
          scriptPath,
          '--incremental',
          '--base-manifest',
          join(tmpOut, 'incremental-manifest.json'),
          '--out',
          tmpOut2,
        ],
        { encoding: 'utf8' },
      )
      const parsed2 = JSON.parse(out2) as { ok: boolean; fileCount: number; unchangedSkippedCount: number }
      assert.equal(parsed2.ok, true)
      assert.equal(parsed2.fileCount, 0)
      assert.ok(parsed2.unchangedSkippedCount >= 1)
    } finally {
      rmSync(tmpOut2, { recursive: true, force: true })
    }
  } finally {
    rmSync(tmpOut, { recursive: true, force: true })
  }
})
