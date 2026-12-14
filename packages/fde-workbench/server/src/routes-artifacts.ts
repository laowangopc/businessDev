import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname } from 'node:path'
import {
  resolveSafeProjectPath,
  type FdePermission,
} from '@deepseek-ai/dsh-fde-workbench-core'
import {
  enforcePermission,
  matchRoute,
  readJsonBody,
  rejectEmpIdSpoofing,
  sendError,
  sendJson,
} from './http.ts'
import type { FdeServerContext } from './router.ts'

const ARTIFACT_REGISTRY: Record<string, { relPath: string; writePermission: FdePermission }> = {
  'spec-meta': { relPath: 'spec/spec-meta.json', writePermission: 'spec:edit' },
  arbitration: { relPath: 'spec/arbitration.json', writePermission: 'spec:edit' },
  'golden-cases': { relPath: 'evals/golden-cases.json', writePermission: 'spec:edit' },
  'ontology-rules': { relPath: 'ontology/custom-rules.json', writePermission: 'ontology:edit' },
  'ontology-meta': { relPath: 'ontology/ontology-meta.json', writePermission: 'ontology:edit' },
  'skill-contracts': { relPath: 'skills/skill-contracts.json', writePermission: 'skills:edit' },
  'agent-routing': { relPath: 'agents/agent-routing.json', writePermission: 'skills:edit' },
  'release-history': { relPath: 'adapters/release-history.json', writePermission: 'deploy:staging' },
  'eval-reviews': { relPath: 'evals/human-reviews.json', writePermission: 'eval:review' },
}

export async function handleArtifactRoutes(
  fde: FdeServerContext,
  method: string,
  pathname: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  // GET /api/fde/activity — recent cross-project gate & release feed
  if (method === 'GET' && pathname === '/api/fde/activity') {
    const projects = fde.store.listProjects()
    const projMap = new Map(projects.map((p) => [p.id, p]))
    const gateRuns = fde.store.listAllGateRuns(20).map((g) => ({
      id: g.id,
      kind: 'gate' as const,
      projectId: g.project_id,
      projectName: projMap.get(g.project_id)?.name ?? g.project_id,
      projectSlug: projMap.get(g.project_id)?.slug ?? g.project_id,
      branch: g.branch_name,
      level: g.gate_level,
      gateLevel: g.gate_level,
      toolName: g.report_path ? g.report_path.split('/').pop() ?? 'gate-runner' : 'gate-runner',
      passed: Boolean(g.passed),
      createdAt: g.created_at,
    }))
    sendJson(res, 200, { items: gateRuns, total: gateRuns.length })
    return true
  }

  // GET / PUT /api/fde/projects/:pid/artifacts/:name
  const artMatch = matchRoute(pathname, '/api/fde/projects/:pid/artifacts/:name')
  if (!artMatch || (method !== 'GET' && method !== 'PUT')) return false

  const project = fde.store.getProject(artMatch.pid!)
  if (!project) {
    sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${artMatch.pid}`)
    return true
  }

  const spec = ARTIFACT_REGISTRY[artMatch.name!]
  if (!spec) {
    sendError(res, 400, 'INVALID_ARTIFACT', `不支持的工程资产标识: ${artMatch.name}`)
    return true
  }

  const targetPath = resolveSafeProjectPath(project.workspace_path, spec.relPath, true)

  if (method === 'GET') {
    if (!existsSync(targetPath)) {
      sendJson(res, 200, { exists: false, data: null, path: spec.relPath })
      return true
    }
    try {
      const raw = readFileSync(targetPath, 'utf8')
      sendJson(res, 200, { exists: true, data: JSON.parse(raw), path: spec.relPath })
    } catch {
      sendJson(res, 200, { exists: false, data: null, path: spec.relPath })
    }
    return true
  }

  if (!enforcePermission(req, res, spec.writePermission)) return true
  const body = await readJsonBody<{ data?: unknown }>(req)
  if (rejectEmpIdSpoofing(body, res)) return true
  mkdirSync(dirname(targetPath), { recursive: true })
  writeFileSync(targetPath, JSON.stringify(body.data ?? null, null, 2), 'utf8')
  sendJson(res, 200, { ok: true, path: spec.relPath, savedAt: new Date().toISOString() })
  return true
}
