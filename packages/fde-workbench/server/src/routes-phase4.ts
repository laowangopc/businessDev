import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  checkoutGitBranch,
  commitWorkspaceChanges,
  createGitBranch,
  ensureGitRepo,
  mergeGitBranch,
  resolveSafeProjectPath,
} from '@deepseek-ai/dsh-fde-workbench-core'
import {
  evaluateCandidateRuleBacktest,
  runPassKEvaluation,
  type CandidateBacktestEvaluation,
  type PassKCaseInput,
} from '@deepseek-ai/dsh-fde-workbench-eval-bridge'
import {
  enforcePermission,
  matchRoute,
  readJsonBody,
  rejectEmpIdSpoofing,
  sendError,
  sendJson,
} from './http.ts'
import type { FdeServerContext } from './router.ts'

export interface CandidateBacktestRecord {
  id: string
  projectId: string
  clusterId: string
  clusterTitleZh: string
  candidateBranch: string
  baseBranch: string
  commitSha: string
  tacitYaml: string
  status: 'tested' | 'promoted' | 'rejected'
  evaluation: CandidateBacktestEvaluation
  createdAt: string
  promotedAt?: string
  mergeCommitSha?: string
}

const FORBIDDEN_CDN_RE =
  /https?:\/\/(?:cdn\.tailwindcss\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)/i

function collectProjectProtectedDomains(fde: FdeServerContext, projectId: string): string[] {
  const connections = fde.store.listPlatformConnections(projectId)
  const list = Array.from(
    new Set(
      connections.flatMap((c) => {
        try {
          const parsed = JSON.parse(c.protected_domains_json || '[]') as unknown
          return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
        } catch {
          return []
        }
      }),
    ),
  )
  return list.length > 0 ? list : ['ipc_mfg_dd']
}

function getBacktestStorePath(fde: FdeServerContext, projectId: string): string {
  const dir = join(dirname(fde.workspacesRoot), 'candidate-backtests')
  mkdirSync(dir, { recursive: true })
  return join(dir, `${projectId}.json`)
}

function loadCandidateBacktests(fde: FdeServerContext, projectId: string): CandidateBacktestRecord[] {
  const p = getBacktestStorePath(fde, projectId)
  if (!existsSync(p)) return []
  try {
    const parsed = JSON.parse(readFileSync(p, 'utf8')) as unknown
    return Array.isArray(parsed) ? (parsed as CandidateBacktestRecord[]) : []
  } catch {
    return []
  }
}

function saveCandidateBacktests(
  fde: FdeServerContext,
  projectId: string,
  records: CandidateBacktestRecord[],
): void {
  const p = getBacktestStorePath(fde, projectId)
  writeFileSync(p, JSON.stringify(records.slice(0, 30), null, 2) + '\n', 'utf8')
}

function defaultCandidateYaml(clusterId: string, clusterTitleZh: string): string {
  const ruleKey = clusterId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'tacit_fix'
  return [
    `- id: rule_${ruleKey}_${Date.now().toString(36)}`,
    `  cluster: "${clusterId}"`,
    `  title: "${clusterTitleZh}"`,
    '  condition: "missing_critical_field == true || source_table_unverified == true"',
    '  fallback_action: "mark_unknown_and_route_manual_review"',
    '  enforce_zero_hallucination: true',
  ].join('\n')
}

function collectDeltaFiles(
  rootDir: string,
  prefix: string,
  maxFiles = 60,
): Array<{ path: string; bytes: number; sha256: string; cdnViolation: string | null }> {
  if (!existsSync(rootDir)) return []
  const items: Array<{ path: string; bytes: number; sha256: string; cdnViolation: string | null }> = []
  function walk(dir: string) {
    if (items.length >= maxFiles || !existsSync(dir)) return
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if (items.length >= maxFiles) return
      if (ent.name === '.git' || ent.name === 'node_modules') continue
      const full = join(dir, ent.name)
      if (ent.isDirectory()) {
        walk(full)
      } else {
        const st = statSync(full)
        if (st.size > 512 * 1024) continue
        const buf = readFileSync(full)
        const rel = `${prefix}/${relative(rootDir, full).replace(/\\/g, '/')}`
        let cdnViolation: string | null = null
        if (/\.(html|css|js|mjs|yaml|yml|md)$/i.test(ent.name)) {
          const m = FORBIDDEN_CDN_RE.exec(buf.toString('utf8'))
          if (m) cdnViolation = m[0]
        }
        items.push({
          path: rel,
          bytes: st.size,
          sha256: createHash('sha256').update(buf).digest('hex'),
          cdnViolation,
        })
      }
    }
  }
  walk(rootDir)
  return items
}

function buildInspectSiteScript(siteLabel: string, expectedDigest: string): string {
  return [
    '#!/usr/bin/env node',
    '/**',
    ` * 10-Second Multi-Site Health Check (${siteLabel})`,
    ' * Verifies local FDE Workbench health, host capabilities, and incremental bundle integrity.',
    ' */',
    'import { existsSync, readFileSync } from "node:fs"',
    'import { join } from "node:path"',
    '',
    'const baseUrl = process.env.FDE_SITE_URL || "http://127.0.0.1:3000"',
    `const expectedDigest = "${expectedDigest}"`,
    'const checks = []',
    'const t0 = Date.now()',
    '',
    'async function run() {',
    '  const manifestPath = join(import.meta.dirname, "incremental-manifest.json")',
    '  if (existsSync(manifestPath)) {',
    '    const m = JSON.parse(readFileSync(manifestPath, "utf8"))',
    '    checks.push({ name: "manifest-digest", ok: !expectedDigest || m.bundleDigest === expectedDigest, detail: m.bundleDigest || "ok" })',
    '    checks.push({ name: "zero-cdn-audit", ok: Boolean(m.zeroCdnAudit?.passed), detail: `${m.fileCount ?? 0} files` })',
    '  }',
    '  try {',
    '    const hRes = await fetch(`${baseUrl}/api/fde/health`, { signal: AbortSignal.timeout(4000) })',
    '    const h = await hRes.json()',
    '    checks.push({ name: "fde-health", ok: hRes.ok && Boolean(h.ok), detail: `mode=${h.mode ?? "unknown"}` })',
    '  } catch (e) {',
    '    checks.push({ name: "fde-health", ok: false, detail: String(e) })',
    '  }',
    '  try {',
    '    const cRes = await fetch(`${baseUrl}/api/fde/host-capabilities`, { signal: AbortSignal.timeout(4000) })',
    '    const c = await cRes.json()',
    '    checks.push({ name: "host-contract", ok: cRes.ok && Boolean(c.contractVersion), detail: c.contractVersion || "missing" })',
    '  } catch (e) {',
    '    checks.push({ name: "host-contract", ok: false, detail: String(e) })',
    '  }',
    '  const ok = checks.every((c) => c.ok)',
    '  console.log(JSON.stringify({ ok, site: ' + JSON.stringify(siteLabel) + ', elapsedMs: Date.now() - t0, checks }, null, 2))',
    '  if (!ok) process.exit(1)',
    '}',
    'run()',
    '',
  ].join('\n')
}

export async function handlePhase4Routes(
  fde: FdeServerContext,
  method: string,
  pathname: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  // POST /api/fde/projects/:pid/eval/pass-k — run Pass@k / Pass^k continuous stability gate
  const passKMatch = matchRoute(pathname, '/api/fde/projects/:pid/eval/pass-k')
  if (passKMatch && method === 'POST') {
    if (!enforcePermission(req, res, 'eval:run')) return true
    const project = fde.store.getProject(passKMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${passKMatch.pid}`)
      return true
    }
    const body = await readJsonBody<{
      k?: number
      thresholdPct?: number
      cases?: PassKCaseInput[]
      batchId?: string
      branchName?: string
    }>(req)
    if (rejectEmpIdSpoofing(body, res)) return true

    const protectedDomains = collectProjectProtectedDomains(fde, project.id)
    const report = await runPassKEvaluation({
      ...(typeof body.k === 'number' ? { k: body.k } : {}),
      ...(typeof body.thresholdPct === 'number' ? { thresholdPct: body.thresholdPct } : {}),
      ...(Array.isArray(body.cases) && body.cases.length > 0 ? { cases: body.cases } : {}),
      ...(typeof body.batchId === 'string' && body.batchId.trim() ? { batchId: body.batchId.trim() } : {}),
      protectedDomains,
    })

    const saved = fde.store.recordPassKRun({
      projectId: project.id,
      batchId: report.batchId,
      k: report.k,
      totalCases: report.totalCases,
      passAtKPct: report.passAtKPct,
      passPowKPct: report.passPowKPct,
      thresholdPct: report.thresholdPct,
      meetsThreshold: report.meetsThreshold,
      unstableCases: report.unstableCases,
      summary: {
        branchName: body.branchName?.trim() || project.active_branch,
        passAtKCount: report.passAtKCount,
        passPowKCount: report.passPowKCount,
        durationMs: report.durationMs,
        evaluatedAt: report.evaluatedAt,
        cases: report.cases,
      },
    })

    sendJson(res, 200, { report, record: saved })
    return true
  }

  // GET /api/fde/projects/:pid/eval/pass-k — list persisted Pass^k stability runs
  if (passKMatch && method === 'GET') {
    const project = fde.store.getProject(passKMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${passKMatch.pid}`)
      return true
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const rawLimit = Number(url.searchParams.get('limit') ?? 20)
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, rawLimit)) : 20
    const rows = fde.store.listPassKRuns(project.id, limit)
    const runs = rows.map((r) => {
      let unstableCases: unknown[] = []
      let summary: Record<string, unknown> = {}
      try {
        unstableCases = JSON.parse(r.unstable_cases_json || '[]') as unknown[]
      } catch {
        unstableCases = []
      }
      try {
        summary = JSON.parse(r.summary_json || '{}') as Record<string, unknown>
      } catch {
        summary = {}
      }
      const passAtKCount =
        typeof summary.passAtKCount === 'number'
          ? summary.passAtKCount
          : Math.round((r.pass_at_k_pct / 100) * r.total_cases)
      const passPowKCount =
        typeof summary.passPowKCount === 'number'
          ? summary.passPowKCount
          : Math.round((r.pass_pow_k_pct / 100) * r.total_cases)
      return {
        id: r.id,
        projectId: r.project_id,
        branchName:
          typeof summary.branchName === 'string' && summary.branchName
            ? summary.branchName
            : project.active_branch,
        batchId: r.batch_id,
        k: r.k,
        totalCases: r.total_cases,
        passAtKCount,
        passPowKCount,
        passAtKPct: r.pass_at_k_pct,
        passPowKPct: r.pass_pow_k_pct,
        thresholdPct: r.threshold_pct,
        meetsThreshold: Boolean(r.meets_threshold),
        unstableCases,
        cases: Array.isArray(summary.cases) ? summary.cases : [],
        durationMs: typeof summary.durationMs === 'number' ? summary.durationMs : 0,
        createdAt: r.created_at,
      }
    })
    sendJson(res, 200, { projectId: project.id, total: runs.length, runs })
    return true
  }

  // GET /api/fde/projects/:pid/staging-diffs/candidate-backtests
  const listBacktestsMatch = matchRoute(
    pathname,
    '/api/fde/projects/:pid/staging-diffs/candidate-backtests',
  )
  if (listBacktestsMatch && method === 'GET') {
    const project = fde.store.getProject(listBacktestsMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${listBacktestsMatch.pid}`)
      return true
    }
    const backtests = loadCandidateBacktests(fde, project.id)
    sendJson(res, 200, { projectId: project.id, total: backtests.length, backtests })
    return true
  }

  // POST /api/fde/projects/:pid/staging-diffs/candidate-backtest
  const backtestMatch = matchRoute(
    pathname,
    '/api/fde/projects/:pid/staging-diffs/candidate-backtest',
  )
  if (backtestMatch && method === 'POST') {
    if (!enforcePermission(req, res, 'eval:run')) return true
    const project = fde.store.getProject(backtestMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${backtestMatch.pid}`)
      return true
    }
    const body = await readJsonBody<{
      clusterId?: string
      clusterTitleZh?: string
      tacitYaml?: string
      baseBranch?: string
    }>(req)
    if (rejectEmpIdSpoofing(body, res)) return true

    const clusterId = (body.clusterId ?? 'fetch_error').trim()
    const clusterTitleZh = (body.clusterTitleZh ?? '业务经验规则候选项').trim()
    const tacitYaml =
      typeof body.tacitYaml === 'string' && body.tacitYaml.trim().length > 0
        ? body.tacitYaml.trim()
        : defaultCandidateYaml(clusterId, clusterTitleZh)

    const gitInfo = ensureGitRepo(project.workspace_path)
    const previousBranch = project.active_branch || gitInfo.currentBranch || 'main'
    const baseBranch = (body.baseBranch ?? previousBranch).trim() || previousBranch
    const safeCluster = clusterId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 24) || 'rule'
    const candidateBranch = `fix/diff-${safeCluster}-${Date.now().toString(36)}`
    const protectedDomains = collectProjectProtectedDomains(fde, project.id)

    let commitSha = 'HEAD'
    try {
      createGitBranch(project.workspace_path, candidateBranch, baseBranch)
      const tacitPath = resolveSafeProjectPath(project.workspace_path, 'spec/tacit_rules.yaml')
      mkdirSync(dirname(tacitPath), { recursive: true })
      const existing = existsSync(tacitPath) ? readFileSync(tacitPath, 'utf8') : 'version: "1.0"\nrules:\n'
      const sep = existing.endsWith('\n') ? '' : '\n'
      writeFileSync(
        tacitPath,
        `${existing}${sep}# candidate-backtest: ${candidateBranch}\n${tacitYaml}\n`,
        'utf8',
      )
      const committed = commitWorkspaceChanges(
        project.workspace_path,
        `chore(fde): candidate tacit rule backtest (${clusterId})`,
      )
      commitSha = committed.commitSha
    } finally {
      try {
        checkoutGitBranch(project.workspace_path, previousBranch)
      } catch {
        // Best-effort restore to prior branch
      }
    }

    const evaluation = evaluateCandidateRuleBacktest({
      clusterId,
      clusterTitleZh,
      tacitYaml,
      protectedDomains,
    })

    const record: CandidateBacktestRecord = {
      id: `bt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      projectId: project.id,
      clusterId,
      clusterTitleZh,
      candidateBranch,
      baseBranch,
      commitSha,
      tacitYaml,
      status: evaluation.readyForSignOff ? 'tested' : 'rejected',
      evaluation,
      createdAt: new Date().toISOString(),
    }

    const existingRecords = loadCandidateBacktests(fde, project.id)
    saveCandidateBacktests(fde, project.id, [record, ...existingRecords])

    sendJson(res, 200, {
      ok: true,
      record,
      restoredBranch: previousBranch,
    })
    return true
  }

  // POST /api/fde/projects/:pid/staging-diffs/candidate-promote
  const promoteMatch = matchRoute(
    pathname,
    '/api/fde/projects/:pid/staging-diffs/candidate-promote',
  )
  if (promoteMatch && method === 'POST') {
    if (!enforcePermission(req, res, 'branch:merge')) return true
    const project = fde.store.getProject(promoteMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${promoteMatch.pid}`)
      return true
    }
    const body = await readJsonBody<{
      backtestId?: string
      candidateBranch?: string
      targetBranch?: string
    }>(req)
    if (rejectEmpIdSpoofing(body, res)) return true

    const records = loadCandidateBacktests(fde, project.id)
    const idx = records.findIndex(
      (r) =>
        (body.backtestId && r.id === body.backtestId) ||
        (body.candidateBranch && r.candidateBranch === body.candidateBranch),
    )
    if (idx < 0) {
      sendError(res, 404, 'BACKTEST_NOT_FOUND', '未找到对应的候选规则回测记录，请先执行分支回测验证')
      return true
    }

    const record = records[idx]!
    if (!record.evaluation.improved || !record.evaluation.zeroRegression) {
      sendError(
        res,
        409,
        'CANDIDATE_GATE_REJECTED',
        '该候选规则未同时满足「评测指标提升」与「零回退」双门禁，已禁止合入主干',
        { evaluation: record.evaluation },
      )
      return true
    }

    const targetBranch = (body.targetBranch ?? record.baseBranch ?? 'main').trim() || 'main'
    const mergeResult = mergeGitBranch(project.workspace_path, record.candidateBranch, targetBranch)
    fde.store.updateProjectBranch(project.id, mergeResult.targetBranch)

    const updated: CandidateBacktestRecord = {
      ...record,
      status: 'promoted',
      promotedAt: new Date().toISOString(),
      mergeCommitSha: mergeResult.commitSha,
    }
    records[idx] = updated
    saveCandidateBacktests(fde, project.id, records)

    sendJson(res, 200, {
      ok: true,
      record: updated,
      mergeResult,
    })
    return true
  }

  // POST /api/fde/offline/incremental-pack — multi-site lightweight incremental delta bundle + 10s site health-check script
  if (method === 'POST' && pathname === '/api/fde/offline/incremental-pack') {
    if (!enforcePermission(req, res, 'deploy:staging')) return true
    const body = await readJsonBody<{
      projectId?: string
      baseVersion?: string
      siteLabel?: string
    }>(req)
    if (rejectEmpIdSpoofing(body, res)) return true

    const project = body.projectId ? fde.store.getProject(body.projectId) : fde.store.listProjects()[0] ?? null
    const siteLabel = (body.siteLabel ?? project?.name ?? '银行内网现场').trim()
    const baseVersion = (body.baseVersion ?? 'v2.0-base').trim()

    const files: Array<{ path: string; bytes: number; sha256: string; cdnViolation: string | null }> = []
    if (project) {
      for (const sub of ['spec', 'skills', 'ontology', 'evals']) {
        files.push(...collectDeltaFiles(join(project.workspace_path, sub), `workspace/${sub}`, 25))
      }
    }

    const repoRoot = resolve(process.cwd())
    const overlayPatch = join(repoRoot, 'fde-workbench.patch.yml')
    if (existsSync(overlayPatch)) {
      const buf = readFileSync(overlayPatch)
      files.push({
        path: 'fde-workbench.patch.yml',
        bytes: buf.length,
        sha256: createHash('sha256').update(buf).digest('hex'),
        cdnViolation: null,
      })
    }

    const distIndex = join(repoRoot, 'dist', 'index.html')
    if (existsSync(distIndex)) {
      const buf = readFileSync(distIndex)
      const m = FORBIDDEN_CDN_RE.exec(buf.toString('utf8'))
      files.push({
        path: 'web-dist/index.html',
        bytes: buf.length,
        sha256: createHash('sha256').update(buf).digest('hex'),
        cdnViolation: m ? m[0] : null,
      })
    }

    const violations = files.filter((f) => f.cdnViolation !== null)
    const totalBytes = files.reduce((acc, f) => acc + f.bytes, 0)
    const digestSource = files.map((f) => `${f.path}:${f.sha256}`).sort().join('\n')
    const bundleDigest = createHash('sha256').update(digestSource || siteLabel).digest('hex')
    const generatedAt = new Date().toISOString()

    const inspectScript = buildInspectSiteScript(siteLabel, bundleDigest)

    const manifest = {
      format: 'fde-incremental-patch/v1',
      generatedAt,
      baseVersion,
      siteLabel,
      projectSlug: project?.slug ?? null,
      projectBranch: project?.active_branch ?? null,
      fileCount: files.length,
      totalBytes,
      bundleDigest,
      zeroCdnAudit: {
        scannedFiles: files.length,
        violations: violations.map((v) => ({ file: v.path, match: v.cdnViolation })),
        passed: violations.length === 0,
      },
      healthCheckScript: 'inspect-site.mjs',
      deltaFiles: files.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })),
    }

    sendJson(res, 200, {
      ok: manifest.zeroCdnAudit.passed,
      manifest,
      inspectScript,
      summary: {
        fileCount: files.length,
        totalBytes,
        zeroCdnPassed: manifest.zeroCdnAudit.passed,
        bundleDigest,
        siteLabel,
        generatedAt,
      },
    })
    return true
  }

  // POST /api/fde/projects/:pid/traces/promote-case — turn any persisted trace into a structured regression case
  const promoteTraceMatch = matchRoute(pathname, '/api/fde/projects/:pid/traces/promote-case')
  if (promoteTraceMatch && method === 'POST') {
    if (!enforcePermission(req, res, 'eval:run')) return true
    const project = fde.store.getProject(promoteTraceMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${promoteTraceMatch.pid}`)
      return true
    }
    const body = await readJsonBody<{
      traceId?: string
      spanId?: string
      title?: string
      question?: string
      expectedBehavior?: string
      category?: string
      note?: string
      recordStagingDiff?: boolean
    }>(req)
    if (rejectEmpIdSpoofing(body, res)) return true

    const traceId = (body.traceId ?? '').trim()
    if (!traceId) {
      sendError(res, 400, 'MISSING_TRACE_ID', '请指定要转为回归用例的调用轨迹编号')
      return true
    }

    const dbSpans = fde.store
      .listRuntimeTraces(project.id, 120)
      .filter((s) => s.trace_id === traceId)
    const bridgeSpans =
      dbSpans.length === 0
        ? (fde.hostBridge?.listTraces(project.id, 120) ?? []).filter((s) => s.traceId === traceId)
        : []

    const primarySpan = body.spanId
      ? dbSpans.find((s) => s.span_id === body.spanId) ?? dbSpans[0]
      : dbSpans.find((s) => s.status === 'error') ?? dbSpans[0]
    const primaryBridgeSpan = body.spanId
      ? bridgeSpans.find((s) => s.spanId === body.spanId) ?? bridgeSpans[0]
      : bridgeSpans.find((s) => s.status === 'error') ?? bridgeSpans[0]

    const hasError =
      dbSpans.some((s) => s.status === 'error') || bridgeSpans.some((s) => s.status === 'error')
    const totalDurationMs =
      dbSpans.length > 0
        ? Math.max(...dbSpans.map((s) => s.duration_ms), 1)
        : bridgeSpans.length > 0
          ? Math.max(...bridgeSpans.map((s) => s.durationMs), 1)
          : 0
    const sourceSpanName =
      primarySpan?.name ?? primaryBridgeSpan?.name ?? 'agent.request.handle'
    const serviceName =
      primarySpan?.service_name ?? primaryBridgeSpan?.serviceName ?? 'fde-runtime'

    const caseId = `reg_trace_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`
    const caseItem = {
      id: caseId,
      title:
        body.title?.trim() ||
        `${hasError ? '异常轨迹回归' : '关键轨迹回归'}：${sourceSpanName}`,
      question:
        body.question?.trim() ||
        `复现运行轨迹 ${traceId}（${serviceName} / ${sourceSpanName}），核查数据口径与异常兜底表现`,
      expectedBehavior:
        body.expectedBehavior?.trim() ||
        (hasError
          ? '缺数或异常环节应触发三值兜底与业务可读提示，禁止编造数据或透传报错'
          : '全链路工具取数、业务规则校验与脱敏回复须稳定通过且耗时可控'),
      category: body.category?.trim() || (hasError ? 'anomaly_regression' : 'trace_regression'),
      sourceTraceId: traceId,
      sourceSpanName,
      serviceName,
      hasError,
      durationMs: totalDurationMs,
      note: body.note?.trim() || undefined,
      createdAt: new Date().toISOString(),
    }

    const datasetRelPath = 'evals/golden-dataset.json'
    const datasetAbsPath = resolveSafeProjectPath(project.workspace_path, datasetRelPath)
    mkdirSync(dirname(datasetAbsPath), { recursive: true })

    let totalCases = 1
    if (existsSync(datasetAbsPath)) {
      try {
        const raw = JSON.parse(readFileSync(datasetAbsPath, 'utf8')) as unknown
        if (Array.isArray(raw)) {
          const next = [...raw, caseItem]
          writeFileSync(datasetAbsPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
          totalCases = next.length
        } else if (raw && typeof raw === 'object') {
          const rec = raw as Record<string, unknown>
          const existingList = Array.isArray(rec.cases) ? rec.cases : []
          const nextList = [...existingList, caseItem]
          writeFileSync(
            datasetAbsPath,
            `${JSON.stringify({ ...rec, cases: nextList }, null, 2)}\n`,
            'utf8',
          )
          totalCases = nextList.length
        } else {
          writeFileSync(
            datasetAbsPath,
            `${JSON.stringify({ version: '1.0', cases: [caseItem] }, null, 2)}\n`,
            'utf8',
          )
        }
      } catch {
        writeFileSync(
          datasetAbsPath,
          `${JSON.stringify({ version: '1.0', cases: [caseItem] }, null, 2)}\n`,
          'utf8',
        )
      }
    } else {
      writeFileSync(
        datasetAbsPath,
        `${JSON.stringify({ version: '1.0', cases: [caseItem] }, null, 2)}\n`,
        'utf8',
      )
    }

    let linkedDiffId: string | null = null
    if (hasError || body.recordStagingDiff) {
      const diff = fde.store.createStagingDiff({
        projectId: project.id,
        agentSlug: project.slug,
        skillSlug: sourceSpanName,
        originalDraft: {
          source: 'runtime_trace',
          traceId,
          spanName: sourceSpanName,
          hasError,
          durationMs: totalDurationMs,
        },
        humanEdited: {
          promotedCaseId: caseId,
          expectedBehavior: caseItem.expectedBehavior,
          note: caseItem.note ?? '由运行轨迹一键沉淀至回归题库',
        },
        diffSummary: `[轨迹转回归] ${traceId.slice(0, 18)} (${sourceSpanName}) -> ${caseId}`,
      })
      linkedDiffId = diff.id
    }

    sendJson(res, 200, {
      ok: true,
      caseItem,
      datasetPath: datasetRelPath,
      totalCases,
      linkedDiffId,
    })
    return true
  }

  return false
}
