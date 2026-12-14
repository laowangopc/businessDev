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
  DifyAdapter,
  OfflineBundleAdapter,
  OpenApiGenericAdapter,
  ProtectedDomainError,
  type OpenApiMappingConfig,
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
import { invokeAdapterChatWithGuardrails } from './guardrail-middleware.ts'
import {
  enforcePermission,
  extractIdempotencyKey,
  matchRoute,
  readJsonBody,
  rejectEmpIdSpoofing,
  replayIdempotentIfExists,
  sendError,
  sendIdempotentJson,
  sendJson,
} from './http.ts'
import type { FdeServerContext } from './router.ts'

async function syncDiscoveredMcpTools(
  fde: FdeServerContext,
  adapter: {
    registerTool?: (tool: {
      id: string
      name: string
      kind: 'http' | 'mcp'
      endpointJson: string
      description: string
    }) => Promise<{ ok: boolean }>
  },
): Promise<{ source: string; syncedCount: number; syncedIds: string[] }> {
  if (!adapter.registerTool || !fde.hostBridge) {
    return { source: 'none', syncedCount: 0, syncedIds: [] }
  }
  const discovery = await fde.hostBridge.listMcpServers()
  const syncedIds: string[] = []
  for (const srv of discovery.servers) {
    try {
      const r = await adapter.registerTool({
        id: srv.id,
        name: srv.name,
        kind: 'mcp',
        endpointJson: JSON.stringify({
          transport: srv.transport,
          endpoint: srv.endpointOrCommand,
          source: srv.source,
        }),
        description: `FDE 托管外部只读工具 (${srv.transport})`,
      })
      if (r.ok) syncedIds.push(srv.id)
    } catch {
      // Best-effort per MCP tool so one offline server doesn't fail whole sync
    }
  }
  return { source: discovery.source, syncedCount: syncedIds.length, syncedIds }
}

function parseProtectedDomainsStrict(record: FdePlatformConnectionRecord): string[] {
  const arr = JSON.parse(record.protected_domains_json) as unknown
  if (!Array.isArray(arr) || arr.some((item) => typeof item !== 'string')) {
    throw new Error('protected_domains_json 策略格式损坏，已拒绝写操作')
  }
  return arr
}

function serializeAdapter(c: FdePlatformConnectionRecord, fde: FdeServerContext) {
  return {
    id: c.id,
    project_id: c.project_id,
    adapter_type: c.adapter_type,
    base_url: c.base_url,
    api_spec_path: c.api_spec_path,
    mapping_config: (() => {
      if (!c.mapping_config_json) return null
      try {
        return JSON.parse(c.mapping_config_json) as Record<string, unknown>
      } catch {
        return null
      }
    })(),
    protected_domains: (() => {
      try {
        return parseProtectedDomainsStrict(c)
      } catch {
        return []
      }
    })(),
    masked_credential: fde.vault.getMasked(c.credential_ref),
    updated_at: c.updated_at,
  }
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
    if (!enforcePermission(req, res, 'data:probe')) return true
    const project = fde.store.getProject(dataProbeMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${dataProbeMatch.pid}`)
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
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${specMatch.pid}`)
      return true
    }
    const specPath = join(project.workspace_path, 'spec', 'spec.yaml')
    if (method === 'GET') {
      const content = existsSync(specPath) ? readFileSync(specPath, 'utf8') : ''
      sendJson(res, 200, { path: specPath, content })
      return true
    }
    if (!enforcePermission(req, res, 'spec:edit')) return true
    const body = await readJsonBody<{ content?: string }>(req)
    if (rejectEmpIdSpoofing(body, res)) return true
    mkdirSync(join(project.workspace_path, 'spec'), { recursive: true })
    writeFileSync(specPath, body.content ?? '', 'utf8')
    sendJson(res, 200, { ok: true, saved: true, path: specPath })
    return true
  }

  // GET/PUT /api/fde/projects/:pid/tacit-rules
  const tacitMatch = matchRoute(pathname, '/api/fde/projects/:pid/tacit-rules')
  if (tacitMatch && (method === 'GET' || method === 'PUT')) {
    const project = fde.store.getProject(tacitMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${tacitMatch.pid}`)
      return true
    }
    const tacitPath = join(project.workspace_path, 'spec', 'tacit_rules.yaml')
    if (method === 'GET') {
      const content = existsSync(tacitPath) ? readFileSync(tacitPath, 'utf8') : ''
      sendJson(res, 200, { path: tacitPath, content })
      return true
    }
    if (!enforcePermission(req, res, 'spec:edit')) return true
    const body = await readJsonBody<{ content?: string }>(req)
    if (rejectEmpIdSpoofing(body, res)) return true
    mkdirSync(join(project.workspace_path, 'spec'), { recursive: true })
    writeFileSync(tacitPath, body.content ?? '', 'utf8')
    sendJson(res, 200, { ok: true, saved: true, path: tacitPath })
    return true
  }

  // POST /api/fde/projects/:pid/ontology/lint
  const ontLintMatch = matchRoute(pathname, '/api/fde/projects/:pid/ontology/lint')
  if (ontLintMatch && method === 'POST') {
    if (!enforcePermission(req, res, 'ontology:sandbox')) return true
    const project = fde.store.getProject(ontLintMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${ontLintMatch.pid}`)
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
    if (!enforcePermission(req, res, 'ontology:sandbox')) return true
    const project = fde.store.getProject(sandboxMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${sandboxMatch.pid}`)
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
    if (!enforcePermission(req, res, 'ontology:sandbox')) return true
    const project = fde.store.getProject(recipesMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${recipesMatch.pid}`)
      return true
    }
    const body = await readJsonBody<{ domainId?: string; skillSlug?: string }>(req)
    if (!body.domainId) {
      sendError(res, 400, 'VALIDATION_ERROR', '缺少 domainId')
      return true
    }
    const result = generateQueryRecipes(project.workspace_path, body.domainId, body.skillSlug)
    sendJson(res, 200, result)
    return true
  }

  // POST /api/fde/projects/:pid/skills/validate
  const skillValMatch = matchRoute(pathname, '/api/fde/projects/:pid/skills/validate')
  if (skillValMatch && method === 'POST') {
    if (!enforcePermission(req, res, 'skills:validate')) return true
    const project = fde.store.getProject(skillValMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${skillValMatch.pid}`)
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
    if (!enforcePermission(req, res, 'skills:validate')) return true
    const project = fde.store.getProject(multiRouteMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${multiRouteMatch.pid}`)
      return true
    }
    const result = await runSkillMultiRouteCheck(join(project.workspace_path, 'skills'))
    sendJson(res, 200, result)
    return true
  }

  // POST /api/fde/projects/:pid/skills/converge-scripts
  const convergeMatch = matchRoute(pathname, '/api/fde/projects/:pid/skills/converge-scripts')
  if (convergeMatch && method === 'POST') {
    if (!enforcePermission(req, res, 'skills:validate')) return true
    const project = fde.store.getProject(convergeMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${convergeMatch.pid}`)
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
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${adaptersMatch.pid}`)
      return true
    }
    const list = fde.store.listPlatformConnections(project.id).map((c) => serializeAdapter(c, fde))
    sendJson(res, 200, { adapters: list, items: list, total: list.length })
    return true
  }

  if (adaptersMatch && method === 'POST') {
    if (!enforcePermission(req, res, 'adapter:manage')) return true
    const project = fde.store.getProject(adaptersMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${adaptersMatch.pid}`)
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
    if (rejectEmpIdSpoofing(body, res)) return true
    const idempKey = extractIdempotencyKey(req, body)
    const idempScope = `POST:/api/fde/projects/${project.id}/adapters`
    if (replayIdempotentIfExists(res, fde.store, idempScope, idempKey)) return true
    const adapterType: AdapterType = body.adapterType ?? 'bomp65'
    if (body.baseUrl) {
      try {
        assertSafeIntranetUrl(body.baseUrl)
      } catch (e) {
        sendError(res, 400, 'UNSAFE_URL', e instanceof Error ? e.message : '不允许的平台地址')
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
    sendIdempotentJson(res, 201, { adapter: serializeAdapter(created, fde) }, fde.store, idempScope, idempKey)
    return true
  }

  // GET / PUT / DELETE /api/fde/projects/:pid/adapters/:aid
  const singleAdapterMatch = matchRoute(pathname, '/api/fde/projects/:pid/adapters/:aid')
  if (singleAdapterMatch && (method === 'GET' || method === 'PUT' || method === 'DELETE')) {
    const project = fde.store.getProject(singleAdapterMatch.pid!)
    const conn = project
      ? fde.store.getPlatformConnectionForProject(project.id, singleAdapterMatch.aid!)
      : null
    if (!project || !conn) {
      sendError(res, 404, 'ADAPTER_NOT_FOUND', '项目或平台适配器不存在（或归属不匹配）')
      return true
    }
    if (method === 'GET') {
      sendJson(res, 200, { adapter: serializeAdapter(conn, fde) })
      return true
    }
    if (!enforcePermission(req, res, 'adapter:manage')) return true
    if (method === 'DELETE') {
      const ok = fde.store.deletePlatformConnection(project.id, conn.id)
      sendJson(res, 200, { ok, deletedId: conn.id })
      return true
    }
    const body = await readJsonBody<{
      adapterType?: AdapterType
      baseUrl?: string | null
      apiSpecPath?: string | null
      mappingConfig?: Record<string, unknown> | null
      adminJwt?: string
      openApiToken?: string
      protectedDomains?: string[]
    }>(req)
    if (rejectEmpIdSpoofing(body, res)) return true
    if (body.baseUrl) {
      try {
        assertSafeIntranetUrl(body.baseUrl)
      } catch (e) {
        sendError(res, 400, 'UNSAFE_URL', e instanceof Error ? e.message : '不允许的平台地址')
        return true
      }
    }
    let credentialRef: string | undefined
    if (body.adminJwt || body.openApiToken) {
      credentialRef = fde.vault.store(
        JSON.stringify({ adminJwt: body.adminJwt ?? '', openApiToken: body.openApiToken ?? '' }),
      ).ref
    }
    const updated = fde.store.updatePlatformConnection(project.id, conn.id, {
      adapterType: body.adapterType,
      baseUrl: body.baseUrl,
      apiSpecPath: body.apiSpecPath,
      mappingConfig: body.mappingConfig,
      credentialRef,
      protectedDomains: body.protectedDomains,
    })
    sendJson(res, 200, { adapter: updated ? serializeAdapter(updated, fde) : null })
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

  // POST /api/fde/projects/:pid/adapters/:aid/test
  const testMatch = matchRoute(pathname, '/api/fde/projects/:pid/adapters/:aid/test')
  if (testMatch && method === 'POST') {
    const project = fde.store.getProject(testMatch.pid!)
    const conn = project
      ? fde.store.getPlatformConnectionForProject(project.id, testMatch.aid!)
      : null
    if (!project || !conn) {
      sendJson(res, 404, { error: '项目或平台适配器不存在（或归属不匹配）' })
      return true
    }
    const protectedDomains = parseProtectedDomainsStrict(conn)
    if (conn.adapter_type === 'offline_bundle') {
      const offline = new OfflineBundleAdapter({
        workspacePath: project.workspace_path,
        protectedDomains,
      })
      sendJson(res, 200, { adapterType: conn.adapter_type, ...(await offline.testConnection()) })
      return true
    }
    const rawCred = fde.vault.resolve(conn.credential_ref)
    const creds = rawCred ? (JSON.parse(rawCred) as { adminJwt?: string; openApiToken?: string }) : {}
    if (conn.adapter_type === 'dify') {
      const mapping = conn.mapping_config_json
        ? (JSON.parse(conn.mapping_config_json) as OpenApiMappingConfig)
        : undefined
      const adapter = new DifyAdapter({
        baseUrl: conn.base_url ?? '',
        apiKey: creds.openApiToken || creds.adminJwt || '',
        ...(mapping ? { mapping } : {}),
        protectedDomains,
        workspacePath: project.workspace_path,
        ...(fde.fetchImpl ? { fetchImpl: fde.fetchImpl } : {}),
      })
      sendJson(res, 200, { adapterType: conn.adapter_type, ...(await adapter.testConnection()) })
      return true
    }
    if (conn.adapter_type === 'openapi_generic') {
      const mapping = conn.mapping_config_json
        ? (JSON.parse(conn.mapping_config_json) as OpenApiMappingConfig)
        : {}
      const adapter = new OpenApiGenericAdapter({
        baseUrl: conn.base_url ?? '',
        bearerToken: creds.openApiToken || creds.adminJwt || '',
        mapping,
        protectedDomains,
        workspacePath: project.workspace_path,
        ...(fde.fetchImpl ? { fetchImpl: fde.fetchImpl } : {}),
      })
      sendJson(res, 200, { adapterType: conn.adapter_type, ...(await adapter.testConnection()) })
      return true
    }
    const adapter = new Bomp65Adapter({
      baseUrl: conn.base_url ?? '',
      adminJwt: creds.adminJwt ?? '',
      openApiToken: creds.openApiToken ?? '',
      protectedDomains,
      workspacePath: project.workspace_path,
      ...(fde.fetchImpl ? { fetchImpl: fde.fetchImpl } : {}),
    })
    sendJson(res, 200, { adapterType: conn.adapter_type, ...(await adapter.testConnection()) })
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
      sendError(res, 404, 'ADAPTER_NOT_FOUND', '项目或平台适配器不存在（或归属不匹配）')
      return true
    }
    const body = await readJsonBody<{
      action?: 'syncOntology' | 'syncSkill' | 'registerTool' | 'syncMcpTools' | 'upsertAgent' | 'exportOffline'
      environment?: 'test' | 'staging' | 'prod'
      releaseScope?: string[]
      domainId?: string
      bundleZipPath?: string
      note?: string
      skillSlug?: string
      skillMeta?: { label?: string; category?: string; version?: string; ontoDeps?: string[] }
      tool?: { id: string; name: string; kind: 'http' | 'mcp'; endpointJson: string; description: string }
      agent?: {
        key?: string
        name: string
        prompt: string
        caps: string[]
        tools: string[]
        model: string
        status: 'active' | 'disabled'
      }
    }>(req)
    if (rejectEmpIdSpoofing(body, res)) return true
    const requiredPerm = body.environment === 'prod' ? 'deploy:prod' : 'deploy:staging'
    if (!enforcePermission(req, res, requiredPerm)) return true
    const protectedDomains = parseProtectedDomainsStrict(conn)
    const shouldSyncMcp =
      body.action === 'syncMcpTools' ||
      (Array.isArray(body.releaseScope) && body.releaseScope.includes('tools'))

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

    const rawCred = fde.vault.resolve(conn.credential_ref)
    const creds = rawCred ? (JSON.parse(rawCred) as { adminJwt?: string; openApiToken?: string }) : {}

    if (conn.adapter_type === 'dify') {
      const mapping = conn.mapping_config_json
        ? (JSON.parse(conn.mapping_config_json) as OpenApiMappingConfig)
        : undefined
      const adapter = new DifyAdapter({
        baseUrl: conn.base_url ?? '',
        apiKey: creds.openApiToken || creds.adminJwt || '',
        ...(mapping ? { mapping } : {}),
        protectedDomains,
        workspacePath: project.workspace_path,
        ...(fde.fetchImpl ? { fetchImpl: fde.fetchImpl } : {}),
      })
      try {
        if (body.action === 'syncMcpTools') {
          const mcpSync = await syncDiscoveredMcpTools(fde, adapter)
          sendJson(res, 200, { adapterType: 'dify', ok: true, mcpSync })
          return true
        }
        if (body.action === 'syncOntology') {
          const safeZipPath = body.bundleZipPath
            ? resolveSafeProjectPath(project.workspace_path, body.bundleZipPath)
            : ''
          const result = await adapter.syncOntology(
            body.domainId ?? '',
            safeZipPath,
            body.note ?? 'FDE Workbench Dify sync',
          )
          const mcpSync = shouldSyncMcp ? await syncDiscoveredMcpTools(fde, adapter) : undefined
          sendJson(res, 200, { adapterType: 'dify', ...result, ...(mcpSync ? { mcpSync } : {}) })
          return true
        }
        if (body.action === 'syncSkill') {
          if (!body.skillSlug) {
            sendError(res, 400, 'VALIDATION_ERROR', '缺少 skillSlug')
            return true
          }
          const skillDir = resolveSafeProjectPath(project.workspace_path, join('skills', body.skillSlug))
          const result = await adapter.syncSkill(body.skillSlug, '', {
            label: body.skillMeta?.label ?? body.skillSlug,
            category: body.skillMeta?.category ?? 'banking',
            version: body.skillMeta?.version ?? '1.0.0',
            ontoDeps: body.skillMeta?.ontoDeps ?? [],
            skillDir,
          })
          sendJson(res, 200, { adapterType: 'dify', ...result })
          return true
        }
        if (body.action === 'registerTool' && body.tool) {
          const result = await adapter.registerTool(body.tool)
          sendJson(res, 200, { adapterType: 'dify', ...result })
          return true
        }
        if (body.action === 'upsertAgent' && body.agent) {
          const result = await adapter.upsertAgent(body.agent)
          sendJson(res, 200, { adapterType: 'dify', ok: true, ...result })
          return true
        }
        sendError(res, 400, 'UNSUPPORTED_ACTION', `Dify 适配器不支持动作: ${String(body.action ?? '')}`)
        return true
      } catch (err) {
        if (err instanceof ProtectedDomainError) {
          sendError(res, 403, err.code, err.message, { domainId: err.domainId, adapterType: 'dify' })
          return true
        }
        throw err
      }
    }

    if (conn.adapter_type === 'openapi_generic') {
      const mapping = conn.mapping_config_json
        ? (JSON.parse(conn.mapping_config_json) as OpenApiMappingConfig)
        : {}
      const adapter = new OpenApiGenericAdapter({
        baseUrl: conn.base_url ?? '',
        bearerToken: creds.openApiToken || creds.adminJwt || '',
        mapping,
        protectedDomains,
        workspacePath: project.workspace_path,
        ...(fde.fetchImpl ? { fetchImpl: fde.fetchImpl } : {}),
      })
      try {
        if (body.action === 'syncOntology') {
          const safeZipPath = body.bundleZipPath
            ? resolveSafeProjectPath(project.workspace_path, body.bundleZipPath)
            : ''
          const result = await adapter.syncOntology(
            body.domainId ?? '',
            safeZipPath,
            body.note ?? 'FDE Workbench OpenAPI sync',
          )
          sendJson(res, 200, { adapterType: 'openapi_generic', ...result })
          return true
        }
        sendJson(res, 400, { error: `OpenAPI 通用适配器暂不支持动作: ${String(body.action ?? '')}` })
        return true
      } catch (err) {
        if (err instanceof ProtectedDomainError) {
          sendJson(res, 403, { error: err.message, code: err.code, domainId: err.domainId })
          return true
        }
        throw err
      }
    }

    const adapter = new Bomp65Adapter({
      baseUrl: conn.base_url ?? '',
      adminJwt: creds.adminJwt ?? '',
      openApiToken: creds.openApiToken ?? '',
      protectedDomains,
      workspacePath: project.workspace_path,
      ...(fde.fetchImpl ? { fetchImpl: fde.fetchImpl } : {}),
    })

    try {
      if (body.action === 'syncMcpTools') {
        const mcpSync = await syncDiscoveredMcpTools(fde, adapter)
        sendJson(res, 200, { ok: true, mcpSync })
        return true
      }

      if (body.action === 'syncOntology') {
        const safeZipPath = body.bundleZipPath
          ? resolveSafeProjectPath(project.workspace_path, body.bundleZipPath)
          : ''
        const result = await adapter.syncOntology(
          body.domainId ?? '',
          safeZipPath,
          body.note ?? 'FDE Workbench sync',
        )
        const mcpSync = shouldSyncMcp ? await syncDiscoveredMcpTools(fde, adapter) : undefined
        sendJson(res, 200, { ...result, ...(mcpSync ? { mcpSync } : {}) })
        return true
      }

      if (body.action === 'syncSkill') {
        if (!body.skillSlug) {
          sendJson(res, 400, { error: '缺少 skillSlug' })
          return true
        }
        const safeZipPath = body.bundleZipPath
          ? resolveSafeProjectPath(project.workspace_path, body.bundleZipPath)
          : ''
        const skillDir = resolveSafeProjectPath(project.workspace_path, join('skills', body.skillSlug))
        const result = await adapter.syncSkill(body.skillSlug, safeZipPath, {
          label: body.skillMeta?.label ?? body.skillSlug,
          category: body.skillMeta?.category ?? 'banking',
          version: body.skillMeta?.version ?? '1.0.0',
          ontoDeps: body.skillMeta?.ontoDeps ?? [],
          skillDir,
        })
        sendJson(res, 200, result)
        return true
      }

      if (body.action === 'registerTool' && body.tool) {
        const result = await adapter.registerTool(body.tool)
        sendJson(res, 200, result)
        return true
      }

      if (body.action === 'upsertAgent' && body.agent) {
        const result = await adapter.upsertAgent(body.agent)
        sendJson(res, 200, { ok: true, ...result })
        return true
      }

      sendJson(res, 400, { error: `不支持的同步动作: ${String(body.action ?? '')}` })
      return true
    } catch (err) {
      if (err instanceof ProtectedDomainError) {
        sendJson(res, 403, { error: err.message, code: err.code, domainId: err.domainId })
        return true
      }
      throw err
    }
  }

  // POST /api/fde/projects/:pid/adapters/:aid/chat — runtime 3-layer guarded chat gateway
  const chatMatch = matchRoute(pathname, '/api/fde/projects/:pid/adapters/:aid/chat')
  if (chatMatch && method === 'POST') {
    const project = fde.store.getProject(chatMatch.pid!)
    const conn = fde.store.getPlatformConnection(chatMatch.aid!)
    if (!project || !conn || conn.project_id !== project.id) {
      sendError(res, 404, 'ADAPTER_NOT_FOUND', '项目或平台适配器不存在')
      return true
    }
    const body = await readJsonBody<{
      agentKey?: string
      question?: string
      conversationId?: string
      traceId?: string
    }>(req)
    if (rejectEmpIdSpoofing(body, res)) return true
    if (!body.question?.trim()) {
      sendError(res, 400, 'VALIDATION_ERROR', '缺少对话问题 question')
      return true
    }
    const protectedDomains = parseProtectedDomainsStrict(conn)
    const rawCred = fde.vault.resolve(conn.credential_ref)
    const creds = rawCred ? (JSON.parse(rawCred) as { adminJwt?: string; openApiToken?: string }) : {}

    const adapter =
      conn.adapter_type === 'dify'
        ? new DifyAdapter({
            baseUrl: conn.base_url ?? '',
            apiKey: creds.openApiToken || creds.adminJwt || '',
            protectedDomains,
            workspacePath: project.workspace_path,
            ...(fde.fetchImpl ? { fetchImpl: fde.fetchImpl } : {}),
          })
        : conn.adapter_type === 'openapi_generic'
          ? new OpenApiGenericAdapter({
              baseUrl: conn.base_url ?? '',
              bearerToken: creds.openApiToken || creds.adminJwt || '',
              mapping: conn.mapping_config_json
                ? (JSON.parse(conn.mapping_config_json) as OpenApiMappingConfig)
                : {},
              protectedDomains,
              workspacePath: project.workspace_path,
              ...(fde.fetchImpl ? { fetchImpl: fde.fetchImpl } : {}),
            })
          : new Bomp65Adapter({
              baseUrl: conn.base_url ?? '',
              adminJwt: creds.adminJwt ?? '',
              openApiToken: creds.openApiToken ?? '',
              protectedDomains,
              workspacePath: project.workspace_path,
              ...(fde.fetchImpl ? { fetchImpl: fde.fetchImpl } : {}),
            })

    const result = await invokeAdapterChatWithGuardrails(
      adapter,
      {
        agentKey: body.agentKey?.trim() || `${project.slug}-agent`,
        question: body.question.trim(),
        ...(body.conversationId ? { conversationId: body.conversationId } : {}),
        ...(body.traceId ? { traceId: body.traceId } : {}),
      },
      {
        projectId: project.id,
        protectedDomains,
        store: fde.store,
        persistAudit: true,
      },
    )
    sendJson(res, result.guardrail.allowed ? 200 : result.httpStatus, result)
    return true
  }

  return false
}
