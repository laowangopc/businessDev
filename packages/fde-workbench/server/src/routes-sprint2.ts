import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import {
  assertSafeIntranetUrl,
  resolveSafeProjectPath,
  type AdapterType,
  type FdePlatformConnectionRecord,
} from '@deepseek-ai/dsh-fde-workbench-core'
import {
  Bomp65Adapter,
  OfflineBundleAdapter,
  ProtectedDomainError,
} from '@deepseek-ai/dsh-fde-workbench-platform-adapters'
import {
  convergeSharedScripts,
  detectScriptDrift,
  generateQueryRecipes,
  profileSampleTables,
  runBompPreflight,
  runOntologyHealthCheck,
  runOntologyRuleSandbox,
  runSkillMultiRouteCheck,
  runSkillProductionValidate,
} from '@deepseek-ai/dsh-fde-workbench-runner'
import { matchRoute, readJsonBody, sendJson } from './http.ts'
import type { FdeServerContext } from './router.ts'

function parseProtectedDomainsStrict(record: FdePlatformConnectionRecord): string[] {
  const arr = JSON.parse(record.protected_domains_json) as unknown
  if (!Array.isArray(arr) || arr.some((item) => typeof item !== 'string')) {
    throw new Error('protected_domains_json 策略格式损坏，已拒绝写操作')
  }
  return arr
}

export async function handleSprint2Routes(
  fde: FdeServerContext,
  method: string,
  pathname: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  // POST /api/fde/projects/:pid/data-probe
  const dataProbeMatch = matchRoute(pathname, '/api/fde/projects/:pid/data-probe')
  if (dataProbeMatch && method === 'POST') {
    const project = fde.store.getProject(dataProbeMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${dataProbeMatch.pid}` })
      return true
    }
    const body = await readJsonBody<{
      sourceName?: string
      tables?: Record<string, Array<Record<string, unknown>>>
    }>(req)
    const result = profileSampleTables(project.workspace_path, {
      sourceName: body.sourceName ?? 'sanitized-sample',
      tables: body.tables ?? {},
    })
    sendJson(res, 200, result)
    return true
  }

  // GET/PUT /api/fde/projects/:pid/spec
  const specMatch = matchRoute(pathname, '/api/fde/projects/:pid/spec')
  if (specMatch && (method === 'GET' || method === 'PUT')) {
    const project = fde.store.getProject(specMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${specMatch.pid}` })
      return true
    }
    const specPath = join(project.workspace_path, 'spec', 'spec.yaml')
    if (method === 'GET') {
      const content = existsSync(specPath) ? readFileSync(specPath, 'utf8') : ''
      sendJson(res, 200, { path: specPath, content })
      return true
    }
    const body = await readJsonBody<{ content?: string }>(req)
    mkdirSync(join(project.workspace_path, 'spec'), { recursive: true })
    writeFileSync(specPath, body.content ?? '', 'utf8')
    sendJson(res, 200, { ok: true, path: specPath })
    return true
  }

  // GET/PUT /api/fde/projects/:pid/tacit-rules
  const tacitMatch = matchRoute(pathname, '/api/fde/projects/:pid/tacit-rules')
  if (tacitMatch && (method === 'GET' || method === 'PUT')) {
    const project = fde.store.getProject(tacitMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${tacitMatch.pid}` })
      return true
    }
    const tacitPath = join(project.workspace_path, 'spec', 'tacit_rules.yaml')
    if (method === 'GET') {
      const content = existsSync(tacitPath) ? readFileSync(tacitPath, 'utf8') : ''
      sendJson(res, 200, { path: tacitPath, content })
      return true
    }
    const body = await readJsonBody<{ content?: string }>(req)
    mkdirSync(join(project.workspace_path, 'spec'), { recursive: true })
    writeFileSync(tacitPath, body.content ?? '', 'utf8')
    sendJson(res, 200, { ok: true, path: tacitPath })
    return true
  }

  // POST /api/fde/projects/:pid/ontology/lint
  const ontLintMatch = matchRoute(pathname, '/api/fde/projects/:pid/ontology/lint')
  if (ontLintMatch && method === 'POST') {
    const project = fde.store.getProject(ontLintMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${ontLintMatch.pid}` })
      return true
    }
    const body = await readJsonBody<{ domainId?: string }>(req)
    const ontDir = body.domainId
      ? join(project.workspace_path, 'ontology', body.domainId)
      : join(project.workspace_path, 'ontology')
    const result = await runOntologyHealthCheck(ontDir)
    fde.store.recordGateRun({
      projectId: project.id,
      branchName: project.active_branch,
      gateLevel: 'L1',
      passed: result.ok,
      summary: { exitCode: result.exitCode, durationMs: result.durationMs, missingScript: result.missingScript },
      reportPath: ontDir,
    })
    sendJson(res, 200, result)
    return true
  }

  // POST /api/fde/projects/:pid/ontology/sandbox-run
  const sandboxMatch = matchRoute(pathname, '/api/fde/projects/:pid/ontology/sandbox-run')
  if (sandboxMatch && method === 'POST') {
    const project = fde.store.getProject(sandboxMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${sandboxMatch.pid}` })
      return true
    }
    const body = await readJsonBody<{ domainId?: string; casesPath?: string }>(req)
    const ontDir = body.domainId
      ? join(project.workspace_path, 'ontology', body.domainId)
      : join(project.workspace_path, 'ontology')
    const safeCasesPath = body.casesPath
      ? resolveSafeProjectPath(project.workspace_path, body.casesPath)
      : undefined
    const result = await runOntologyRuleSandbox(ontDir, safeCasesPath)
    sendJson(res, 200, result)
    return true
  }

  // POST /api/fde/projects/:pid/ontology/gen-recipes
  const recipesMatch = matchRoute(pathname, '/api/fde/projects/:pid/ontology/gen-recipes')
  if (recipesMatch && method === 'POST') {
    const project = fde.store.getProject(recipesMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${recipesMatch.pid}` })
      return true
    }
    const body = await readJsonBody<{ domainId?: string; skillSlug?: string }>(req)
    if (!body.domainId) {
      sendJson(res, 400, { error: '缺少 domainId' })
      return true
    }
    const result = generateQueryRecipes(project.workspace_path, body.domainId, body.skillSlug)
    sendJson(res, 200, result)
    return true
  }

  // POST /api/fde/projects/:pid/skills/validate
  const skillValMatch = matchRoute(pathname, '/api/fde/projects/:pid/skills/validate')
  if (skillValMatch && method === 'POST') {
    const project = fde.store.getProject(skillValMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${skillValMatch.pid}` })
      return true
    }
    const body = await readJsonBody<{ skillSlug?: string }>(req)
    const skillDir = body.skillSlug
      ? join(project.workspace_path, 'skills', body.skillSlug)
      : join(project.workspace_path, 'skills')
    const result = await runSkillProductionValidate(skillDir)
    fde.store.recordGateRun({
      projectId: project.id,
      branchName: project.active_branch,
      gateLevel: 'L2',
      passed: result.ok,
      summary: { exitCode: result.exitCode, durationMs: result.durationMs, missingScript: result.missingScript },
      reportPath: skillDir,
    })
    sendJson(res, 200, result)
    return true
  }

  // POST /api/fde/projects/:pid/skills/multi-route
  const multiRouteMatch = matchRoute(pathname, '/api/fde/projects/:pid/skills/multi-route')
  if (multiRouteMatch && method === 'POST') {
    const project = fde.store.getProject(multiRouteMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${multiRouteMatch.pid}` })
      return true
    }
    const result = await runSkillMultiRouteCheck(join(project.workspace_path, 'skills'))
    sendJson(res, 200, result)
    return true
  }

  // POST /api/fde/projects/:pid/skills/converge-scripts
  const convergeMatch = matchRoute(pathname, '/api/fde/projects/:pid/skills/converge-scripts')
  if (convergeMatch && method === 'POST') {
    const project = fde.store.getProject(convergeMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${convergeMatch.pid}` })
      return true
    }
    const body = await readJsonBody<{ dryRun?: boolean }>(req)
    if (body.dryRun) {
      sendJson(res, 200, { syncedFiles: [], report: detectScriptDrift(project.workspace_path) })
      return true
    }
    sendJson(res, 200, convergeSharedScripts(project.workspace_path))
    return true
  }

  // GET/POST /api/fde/projects/:pid/adapters
  const adaptersMatch = matchRoute(pathname, '/api/fde/projects/:pid/adapters')
  if (adaptersMatch && method === 'GET') {
    const project = fde.store.getProject(adaptersMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${adaptersMatch.pid}` })
      return true
    }
    const list = fde.store.listPlatformConnections(project.id).map((c) => ({
      id: c.id,
      project_id: c.project_id,
      adapter_type: c.adapter_type,
      base_url: c.base_url,
      protected_domains: (() => {
        try {
          return parseProtectedDomainsStrict(c)
        } catch {
          return []
        }
      })(),
      masked_credential: fde.vault.getMasked(c.credential_ref),
      updated_at: c.updated_at,
    }))
    sendJson(res, 200, { adapters: list })
    return true
  }

  if (adaptersMatch && method === 'POST') {
    const project = fde.store.getProject(adaptersMatch.pid!)
    if (!project) {
      sendJson(res, 404, { error: `项目不存在: ${adaptersMatch.pid}` })
      return true
    }
    const body = await readJsonBody<{
      adapterType?: AdapterType
      baseUrl?: string
      apiSpecPath?: string
      mappingConfig?: Record<string, unknown>
      adminJwt?: string
      openApiToken?: string
      protectedDomains?: string[]
    }>(req)
    const adapterType: AdapterType = body.adapterType ?? 'bomp65'
    if (body.baseUrl) {
      try {
        assertSafeIntranetUrl(body.baseUrl)
      } catch (e) {
        sendJson(res, 400, { error: e instanceof Error ? e.message : '不允许的平台地址' })
        return true
      }
    }
    let credentialRef: string | null = null
    if (body.adminJwt || body.openApiToken) {
      const stored = fde.vault.store(
        JSON.stringify({ adminJwt: body.adminJwt ?? '', openApiToken: body.openApiToken ?? '' }),
      )
      credentialRef = stored.ref
    }
    const created = fde.store.createPlatformConnection({
      projectId: project.id,
      adapterType,
      baseUrl: body.baseUrl ?? null,
      apiSpecPath: body.apiSpecPath ?? null,
      mappingConfig: body.mappingConfig ?? null,
      credentialRef,
      protectedDomains: body.protectedDomains ?? [],
    })
    sendJson(res, 201, {
      adapter: {
        id: created.id,
        project_id: created.project_id,
        adapter_type: created.adapter_type,
        base_url: created.base_url,
        protected_domains: parseProtectedDomainsStrict(created),
        masked_credential: fde.vault.getMasked(created.credential_ref),
      },
    })
    return true
  }

  // POST /api/fde/projects/:pid/adapters/:aid/preflight
  const preflightMatch = matchRoute(pathname, '/api/fde/projects/:pid/adapters/:aid/preflight')
  if (preflightMatch && method === 'POST') {
    const project = fde.store.getProject(preflightMatch.pid!)
    const conn = project
      ? fde.store.getPlatformConnectionForProject(project.id, preflightMatch.aid!)
      : null
    if (!project || !conn) {
      sendJson(res, 404, { error: '项目或平台适配器不存在（或归属不匹配）' })
      return true
    }
    const args = conn.base_url ? ['--base-url', conn.base_url, '--json'] : ['--json']
    const result = await runBompPreflight(args)
    fde.store.recordGateRun({
      projectId: project.id,
      branchName: project.active_branch,
      gateLevel: 'L0',
      passed: result.ok,
      summary: { exitCode: result.exitCode, durationMs: result.durationMs, missingScript: result.missingScript },
      reportPath: result.scriptPath,
    })
    sendJson(res, 200, result)
    return true
  }

  // POST /api/fde/projects/:pid/adapters/:aid/sync
  const syncMatch = matchRoute(pathname, '/api/fde/projects/:pid/adapters/:aid/sync')
  if (syncMatch && method === 'POST') {
    const project = fde.store.getProject(syncMatch.pid!)
    const conn = project
      ? fde.store.getPlatformConnectionForProject(project.id, syncMatch.aid!)
      : null
    if (!project || !conn) {
      sendJson(res, 404, { error: '项目或平台适配器不存在（或归属不匹配）' })
      return true
    }
    const body = await readJsonBody<{
      action?: 'syncOntology' | 'exportOffline'
      domainId?: string
      bundleZipPath?: string
      note?: string
    }>(req)
    const protectedDomains = parseProtectedDomainsStrict(conn)

    if (conn.adapter_type === 'offline_bundle' || body.action === 'exportOffline') {
      const offline = new OfflineBundleAdapter({
        workspacePath: project.workspace_path,
        protectedDomains,
      })
      const outDir = join(project.workspace_path, 'evals', 'releases', `offline-${Date.now()}`)
      const exported = await offline.exportOfflineBundle(outDir)
      sendJson(res, 200, { ok: true, mode: 'offline_bundle', ...exported })
      return true
    }

    if (body.action !== 'syncOntology') {
      sendJson(res, 400, { error: `不支持的同步动作: ${String(body.action ?? '')}` })
      return true
    }

    const safeZipPath = body.bundleZipPath
      ? resolveSafeProjectPath(project.workspace_path, body.bundleZipPath)
      : ''

    const rawCred = fde.vault.resolve(conn.credential_ref)
    const creds = rawCred ? (JSON.parse(rawCred) as { adminJwt?: string; openApiToken?: string }) : {}
    const adapter = new Bomp65Adapter({
      baseUrl: conn.base_url ?? '',
      adminJwt: creds.adminJwt ?? '',
      openApiToken: creds.openApiToken ?? '',
      protectedDomains,
      workspacePath: project.workspace_path,
      ...(fde.fetchImpl ? { fetchImpl: fde.fetchImpl } : {}),
    })

    try {
      const result = await adapter.syncOntology(
        body.domainId ?? '',
        safeZipPath,
        body.note ?? 'FDE Workbench sync',
      )
      sendJson(res, 200, result)
    } catch (err) {
      if (err instanceof ProtectedDomainError) {
        sendJson(res, 403, { error: err.message, code: err.code, domainId: err.domainId })
        return true
      }
      throw err
    }
    return true
  }

  return false
}
