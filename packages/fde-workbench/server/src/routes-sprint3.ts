import { appendFileSync, existsSync, mkdirSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import {
  EvalWorkbenchClient,
  buildAgentBaselinesV1,
  extractTacitRuleFromDiff,
} from '@deepseek-ai/dsh-fde-workbench-eval-bridge'
import { runBompL3Eval } from '@deepseek-ai/dsh-fde-workbench-runner'
import { matchRoute, readJsonBody, sendJson } from './http.ts'
import type { FdeServerContext } from './router.ts'

export async function handleSprint3Routes(
  fde: FdeServerContext,
  method: string,
  pathname: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  // POST /api/fde/projects/:pid/eval/l3-smoke
  const l3Match = matchRoute(pathname, '/api/fde/projects/:pid/eval/l3-smoke')
  if (l3Match && method === 'POST') {
    const project = fde.store.getProject(l3Match.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${l3Match.pid}` })
      return true
    }
    const body = await readJsonBody<{ agentKey?: string }>(req)
    const args = body.agentKey ? ['--agent', body.agentKey, '--json'] : ['--json']
    const result = await runBompL3Eval(args)
    fde.store.recordGateRun({
      projectId: project.id,
      branchName: project.active_branch,
      gateLevel: 'L3',
      passed: result.ok,
      summary: { exitCode: result.exitCode, durationMs: result.durationMs, missingScript: result.missingScript },
      reportPath: result.scriptPath,
    })
    sendJson(res, 200, result)
    return true
  }

  // POST /api/fde/projects/:pid/eval/push-workbench
  const pushMatch = matchRoute(pathname, '/api/fde/projects/:pid/eval/push-workbench')
  if (pushMatch && method === 'POST') {
    const project = fde.store.getProject(pushMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${pushMatch.pid}` })
      return true
    }
    const body = await readJsonBody<{
      evalProjectId?: string
      agentId?: string
    }>(req)
    const bundle = buildAgentBaselinesV1(project.workspace_path, project.slug)
    const client = new EvalWorkbenchClient({
      ...(fde.fetchImpl ? { fetchImpl: fde.fetchImpl } : {}),
    })

    const evalProjectId = body.evalProjectId ?? project.workbench_eval_project_id
    if (!evalProjectId || !body.agentId) {
      sendJson(res, 200, {
        pushed: false,
        reason: '未指定 evalProjectId 或 agentId，已生成 agent-baselines/v1 草案包供复核',
        bundle,
      })
      return true
    }

    const imported = await client.importBaselines(evalProjectId, body.agentId, bundle)
    fde.store.recordGateRun({
      projectId: project.id,
      branchName: project.active_branch,
      gateLevel: 'L4_SYNC',
      passed: imported.ok,
      summary: { status: imported.status, caseCount: bundle.cases.length },
      reportPath: `eval-workbench:${evalProjectId}/${body.agentId}`,
    })
    sendJson(res, imported.ok ? 200 : 502, { pushed: imported.ok, imported, bundle })
    return true
  }

  // GET /api/fde/projects/:pid/eval/workbench-summary
  const summaryMatch = matchRoute(pathname, '/api/fde/projects/:pid/eval/workbench-summary')
  if (summaryMatch && method === 'GET') {
    const project = fde.store.getProject(summaryMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${summaryMatch.pid}` })
      return true
    }
    const client = new EvalWorkbenchClient({
      ...(fde.fetchImpl ? { fetchImpl: fde.fetchImpl } : {}),
    })
    const health = await client.health()
    const gateRuns = fde.store.listGateRuns(project.id)
    sendJson(res, 200, {
      projectId: project.id,
      workbenchEvalProjectId: project.workbench_eval_project_id,
      workbenchHealth: health,
      gateRuns,
    })
    return true
  }

  // GET/POST /api/fde/projects/:pid/staging-diffs
  const diffsMatch = matchRoute(pathname, '/api/fde/projects/:pid/staging-diffs')
  if (diffsMatch && method === 'GET') {
    const project = fde.store.getProject(diffsMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${diffsMatch.pid}` })
      return true
    }
    sendJson(res, 200, { diffs: fde.store.listStagingDiffs(project.id) })
    return true
  }

  if (diffsMatch && method === 'POST') {
    const project = fde.store.getProject(diffsMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${diffsMatch.pid}` })
      return true
    }
    const body = await readJsonBody<{
      agentSlug?: string
      skillSlug?: string
      originalDraft?: unknown
      humanEdited?: unknown
      diffSummary?: string
    }>(req)
    if (!body.agentSlug || !body.diffSummary) {
      sendJson(res, 400, { error: '缺少 agentSlug 或 diffSummary' })
      return true
    }
    const diff = fde.store.createStagingDiff({
      projectId: project.id,
      agentSlug: body.agentSlug,
      skillSlug: body.skillSlug ?? null,
      originalDraft: body.originalDraft ?? {},
      humanEdited: body.humanEdited ?? {},
      diffSummary: body.diffSummary,
    })
    sendJson(res, 201, { diff })
    return true
  }

  // POST /api/fde/projects/:pid/staging-diffs/extract
  const extractMatch = matchRoute(pathname, '/api/fde/projects/:pid/staging-diffs/extract')
  if (extractMatch && method === 'POST') {
    const project = fde.store.getProject(extractMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${extractMatch.pid}` })
      return true
    }
    const pending = fde.store.listStagingDiffs(project.id, 'pending')
    const drafts = pending.map((d) => extractTacitRuleFromDiff(d))

    if (drafts.length > 0) {
      const specDir = join(project.workspace_path, 'spec')
      mkdirSync(specDir, { recursive: true })
      const tacitPath = join(specDir, 'tacit_rules.yaml')
      const prefix = existsSync(tacitPath) ? '\n' : 'version: "1.0"\nrules:\n'
      appendFileSync(tacitPath, prefix + drafts.map((d) => d.yamlSnippet).join('\n') + '\n', 'utf8')
      for (const draft of drafts) {
        fde.store.updateStagingDiffStatus(draft.sourceDiffId, {
          status: 'extracted',
          extractedRuleId: draft.ruleId,
        })
      }
    }

    sendJson(res, 200, { extractedCount: drafts.length, drafts })
    return true
  }

  return false
}
