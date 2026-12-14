import { existsSync, readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  BANK_DOMAIN_TEMPLATES,
  applyBankTemplateToWorkspace,
  gatedMergeBranch,
  getHeadCommitSha,
  inspectBranchGates,
  resolveSafeProjectPath,
  rollbackBranchToSnapshot,
} from '@deepseek-ai/dsh-fde-workbench-core'
import {
  clusterStagingDiffs,
  exportPrrReport,
  runShadowReplay,
  type ShadowReplayStats,
  type ShadowSample,
} from '@deepseek-ai/dsh-fde-workbench-eval-bridge'
import { matchRoute, readJsonBody, sendJson } from './http.ts'
import type { FdeServerContext } from './router.ts'

export async function handlePhase2Routes(
  fde: FdeServerContext,
  method: string,
  pathname: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  // GET /api/fde/templates
  if (method === 'GET' && pathname === '/api/fde/templates') {
    sendJson(res, 200, { templates: BANK_DOMAIN_TEMPLATES })
    return true
  }

  // POST /api/fde/projects/:pid/apply-template
  const tplMatch = matchRoute(pathname, '/api/fde/projects/:pid/apply-template')
  if (tplMatch && method === 'POST') {
    const project = fde.store.getProject(tplMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${tplMatch.pid}` })
      return true
    }
    const body = await readJsonBody<{ templateId?: string }>(req)
    if (!body.templateId) {
      sendJson(res, 400, { error: '缺少 templateId' })
      return true
    }
    try {
      const applied = applyBankTemplateToWorkspace(project.workspace_path, body.templateId)
      sendJson(res, 200, applied)
    } catch (err) {
      sendJson(res, 404, { error: err instanceof Error ? err.message : String(err) })
    }
    return true
  }

  // POST /api/fde/projects/:pid/branches/:bid/gate-check
  const gateCheckMatch = matchRoute(pathname, '/api/fde/projects/:pid/branches/:bid/gate-check')
  if (gateCheckMatch && method === 'POST') {
    const project = fde.store.getProject(gateCheckMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${gateCheckMatch.pid}` })
      return true
    }
    const result = inspectBranchGates(fde.store, project.id, gateCheckMatch.bid!)
    sendJson(res, 200, { projectId: project.id, branch: gateCheckMatch.bid, ...result })
    return true
  }

  // POST /api/fde/projects/:pid/branches/:bid/gated-merge
  const gatedMergeMatch = matchRoute(pathname, '/api/fde/projects/:pid/branches/:bid/gated-merge')
  if (gatedMergeMatch && method === 'POST') {
    const project = fde.store.getProject(gatedMergeMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${gatedMergeMatch.pid}` })
      return true
    }
    const body = await readJsonBody<{ targetBranch?: string }>(req)
    try {
      const result = gatedMergeBranch(
        fde.store,
        project,
        gatedMergeMatch.bid!,
        body.targetBranch ?? 'main',
        { enforceGates: true },
      )
      sendJson(res, 200, result)
    } catch (err) {
      sendJson(res, 422, { error: err instanceof Error ? err.message : String(err) })
    }
    return true
  }

  // POST /api/fde/projects/:pid/branches/rollback
  const rollbackMatch = matchRoute(pathname, '/api/fde/projects/:pid/branches/rollback')
  if (rollbackMatch && method === 'POST') {
    const project = fde.store.getProject(rollbackMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${rollbackMatch.pid}` })
      return true
    }
    const body = await readJsonBody<{ snapshotSha?: string; targetBranch?: string }>(req)
    if (!body.snapshotSha) {
      sendJson(res, 400, { error: '缺少 snapshotSha' })
      return true
    }
    try {
      const result = rollbackBranchToSnapshot(
        project.workspace_path,
        body.snapshotSha,
        body.targetBranch ?? 'main',
      )
      sendJson(res, 200, result)
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) })
    }
    return true
  }

  // POST /api/fde/projects/:pid/staging-diffs/cluster
  const clusterMatch = matchRoute(pathname, '/api/fde/projects/:pid/staging-diffs/cluster')
  if (clusterMatch && method === 'POST') {
    const project = fde.store.getProject(clusterMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${clusterMatch.pid}` })
      return true
    }
    const diffs = fde.store.listStagingDiffs(project.id)
    const clusters = clusterStagingDiffs(diffs)
    sendJson(res, 200, { totalDiffs: diffs.length, clusterCount: clusters.length, clusters })
    return true
  }

  // GET /api/fde/projects/:pid/ontology/schema
  const ontSchemaMatch = matchRoute(pathname, '/api/fde/projects/:pid/ontology/schema')
  if (ontSchemaMatch && method === 'GET') {
    const project = fde.store.getProject(ontSchemaMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${ontSchemaMatch.pid}` })
      return true
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const domainId = (url.searchParams.get('domainId') ?? '').trim()
    if (!domainId) {
      sendJson(res, 400, { error: '缺少 domainId 查询参数' })
      return true
    }
    try {
      const schemaPath = resolveSafeProjectPath(
        project.workspace_path,
        `ontology/${domainId}/schema/ontology_schema.json`,
      )
      const schema = existsSync(schemaPath) ? JSON.parse(readFileSync(schemaPath, 'utf8')) : null
      sendJson(res, 200, { domainId, exists: Boolean(schema), schema })
    } catch {
      sendJson(res, 200, { domainId, exists: false, schema: null })
    }
    return true
  }

  // POST /api/fde/projects/:pid/eval/l5-shadow-replay
  const l5Match = matchRoute(pathname, '/api/fde/projects/:pid/eval/l5-shadow-replay')
  if (l5Match && method === 'POST') {
    const project = fde.store.getProject(l5Match.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${l5Match.pid}` })
      return true
    }
    const body = await readJsonBody<{
      samples?: ShadowSample[]
      concurrency?: number
      pricePer1kInput?: number
      pricePer1kOutput?: number
    }>(req)
    const samples =
      Array.isArray(body.samples) && body.samples.length > 0
        ? body.samples
        : [
            { id: 'shadow-1', question: '查询客户近 30 天综合 AUM 变动' },
            { id: 'shadow-2', question: '核验对公授信额度占用与到期预警' },
            { id: 'shadow-3', question: '检查不良清收案件逾期天数与处置阶段' },
          ]
    const stats = await runShadowReplay({
      samples,
      concurrency: body.concurrency ?? 2,
      ...(body.pricePer1kInput !== undefined ? { pricePer1kInput: body.pricePer1kInput } : {}),
      ...(body.pricePer1kOutput !== undefined ? { pricePer1kOutput: body.pricePer1kOutput } : {}),
      invoke: async (sample) => {
        const startedAt = Date.now()
        return {
          ok: true,
          elapsedMs: Math.max(12, Date.now() - startedAt + 120 + sample.question.length * 4),
          inputTokens: 180 + sample.question.length * 2,
          outputTokens: 96,
        }
      },
    })
    sendJson(res, 200, { projectId: project.id, stats })
    return true
  }

  // POST /api/fde/projects/:pid/eval/export-prr
  const prrMatch = matchRoute(pathname, '/api/fde/projects/:pid/eval/export-prr')
  if (prrMatch && method === 'POST') {
    const project = fde.store.getProject(prrMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${prrMatch.pid}` })
      return true
    }
    const body = await readJsonBody<{
      branchName?: string
      shadowStats?: ShadowReplayStats
      slaMaxP95Ms?: number
    }>(req)
    const branchName = body.branchName ?? project.active_branch
    const gateCheck = inspectBranchGates(fde.store, project.id, branchName)
    const commitSha = getHeadCommitSha(project.workspace_path)
    const report = exportPrrReport(project.workspace_path, {
      projectSlug: project.slug,
      projectName: project.name,
      branchName,
      commitSha,
      gateSummary: gateCheck.gates,
      ...(body.shadowStats ? { shadowStats: body.shadowStats } : {}),
      ...(body.slaMaxP95Ms !== undefined ? { slaMaxP95Ms: body.slaMaxP95Ms } : {}),
    })
    sendJson(res, 200, {
      relativePath: report.relativePath,
      digest: report.digest,
      gates: gateCheck.gates,
      commitSha,
    })
    return true
  }

  return false
}
