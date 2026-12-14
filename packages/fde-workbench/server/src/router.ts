import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import {
  CreateLlmProfileInputSchema,
  CreateProjectInputSchema,
  EncryptedCredentialVault,
  FdeWorkbenchStore,
  UpdateLlmProfileInputSchema,
  UpdateProjectInputSchema,
  assertSafeIntranetUrl,
  checkoutGitBranch,
  createGitBranch,
  ensureGitRepo,
  initFdeWorkspace,
  listGitBranches,
  mergeGitBranch,
  resolveWorkbenchMode,
  type FdeLlmProfileRecord,
  type FdeLlmProfileView,
  type LlmCapabilities,
  type WorkbenchMode,
} from '@deepseek-ai/dsh-fde-workbench-core'
import {
  probeIntranetLlm,
  selectIntranetLlmProfile,
  type FdeTaskKind,
} from '@deepseek-ai/dsh-fde-workbench-llm-intranet'
import {
  enforcePermission,
  extractIdempotencyKey,
  matchRoute,
  paginateItems,
  readJsonBody,
  rejectEmpIdSpoofing,
  replayIdempotentIfExists,
  resolveRequestRole,
  sendError,
  sendIdempotentJson,
  sendJson,
} from './http.ts'
import { createStandaloneHostBridge, type IFdeHostBridge } from './dsh-bridge/index.ts'
import { handleArtifactRoutes } from './routes-artifacts.ts'
import { handleBridgeRoutes } from './routes-bridge.ts'
import { handlePhase2Routes } from './routes-phase2.ts'
import { handlePhase4Routes } from './routes-phase4.ts'
import { handleSprint2Routes } from './routes-sprint2.ts'
import { handleSprint3Routes } from './routes-sprint3.ts'

export interface FdeServerContext {
  store: FdeWorkbenchStore
  vault: EncryptedCredentialVault
  workspacesRoot: string
  mode: WorkbenchMode
  hostBridge?: IFdeHostBridge
  fetchImpl?: typeof fetch
}

function toLlmProfileView(record: FdeLlmProfileRecord, vault: EncryptedCredentialVault): FdeLlmProfileView {
  let capabilities: LlmCapabilities | null = null
  if (record.capabilities_json) {
    try {
      capabilities = JSON.parse(record.capabilities_json) as LlmCapabilities
    } catch {
      capabilities = null
    }
  }
  const { capabilities_json: _ignored, ...rest } = record
  return {
    ...rest,
    capabilities,
    masked_api_key: vault.getMasked(record.credential_ref),
  }
}

export function createFdeRequestHandler(fde: FdeServerContext) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const method = (req.method ?? 'GET').toUpperCase()
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const pathname = url.pathname

    try {
      // GET /api/fde/health
      if (method === 'GET' && pathname === '/api/fde/health') {
        sendJson(res, 200, {
          ok: true,
          mode: fde.mode,
          role: resolveRequestRole(req),
          airGapped: true,
          sprint: 'prd-v2-complete',
          workspacesRoot: fde.workspacesRoot,
        })
        return
      }

      // GET /api/fde/projects (with optional q, page, pageSize)
      if (method === 'GET' && pathname === '/api/fde/projects') {
        const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
        const all = fde.store.listProjects().filter((p) => {
          if (!q) return true
          return (
            p.name.toLowerCase().includes(q) ||
            p.slug.toLowerCase().includes(q) ||
            p.active_branch.toLowerCase().includes(q) ||
            (p.remarks ?? '').toLowerCase().includes(q)
          )
        })
        const paged = paginateItems(all, url)
        sendJson(res, 200, { projects: paged.items, ...paged })
        return
      }

      // POST /api/fde/projects
      if (method === 'POST' && pathname === '/api/fde/projects') {
        if (!enforcePermission(req, res, 'project:write')) return
        const body = await readJsonBody(req)
        if (rejectEmpIdSpoofing(body, res)) return
        const idempKey = extractIdempotencyKey(req, body)
        const idempScope = 'POST:/api/fde/projects'
        if (replayIdempotentIfExists(res, fde.store, idempScope, idempKey)) return
        const parsed = CreateProjectInputSchema.safeParse(body)
        if (!parsed.success) {
          sendError(res, 400, 'VALIDATION_ERROR', '参数校验失败', {
            fields: parsed.error.flatten(),
          })
          return
        }
        const existing = fde.store.getProject(parsed.data.slug)
        if (existing) {
          sendError(res, 409, 'PROJECT_SLUG_CONFLICT', `项目 slug 已存在: ${parsed.data.slug}`)
          return
        }
        const workspacePath = join(fde.workspacesRoot, parsed.data.slug)
        const scaffold = initFdeWorkspace(workspacePath, {
          slug: parsed.data.slug,
          name: parsed.data.name,
        })
        const gitInfo = ensureGitRepo(workspacePath)
        const project = fde.store.createProject({
          slug: parsed.data.slug,
          name: parsed.data.name,
          workspacePath,
          activeBranch: gitInfo.currentBranch,
          workbenchEvalProjectId: parsed.data.workbenchEvalProjectId ?? null,
          status: parsed.data.status,
          riskLevel: parsed.data.riskLevel,
          remarks: parsed.data.remarks ?? null,
        })
        sendIdempotentJson(
          res,
          201,
          { project, scaffold, git: gitInfo },
          fde.store,
          idempScope,
          idempKey,
        )
        return
      }

      // GET / PUT / DELETE /api/fde/projects/:pid
      const singleProjMatch = matchRoute(pathname, '/api/fde/projects/:pid')
      if (singleProjMatch) {
        const project = fde.store.getProject(singleProjMatch.pid!)
        if (!project) {
          sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${singleProjMatch.pid}`)
          return
        }
        if (method === 'GET') {
          sendJson(res, 200, { project })
          return
        }
        if (method === 'PUT') {
          if (!enforcePermission(req, res, 'project:write')) return
          const body = await readJsonBody(req)
          if (rejectEmpIdSpoofing(body, res)) return
          const parsed = UpdateProjectInputSchema.safeParse(body)
          if (!parsed.success) {
            sendError(res, 400, 'VALIDATION_ERROR', '项目更新参数校验失败', {
              fields: parsed.error.flatten(),
            })
            return
          }
          const updated = fde.store.updateProject(project.id, {
            name: parsed.data.name,
            activeBranch: parsed.data.activeBranch,
            workbenchEvalProjectId: parsed.data.workbenchEvalProjectId,
            status: parsed.data.status,
            riskLevel: parsed.data.riskLevel,
            remarks: parsed.data.remarks,
          })
          sendJson(res, 200, { project: updated })
          return
        }
        if (method === 'DELETE') {
          if (!enforcePermission(req, res, 'project:delete')) return
          const ok = fde.store.deleteProject(project.id)
          sendJson(res, 200, { ok, deletedId: project.id })
          return
        }
      }

      // GET /api/fde/projects/:pid/branches
      const branchesMatch = matchRoute(pathname, '/api/fde/projects/:pid/branches')
      if (branchesMatch && method === 'GET') {
        const project = fde.store.getProject(branchesMatch.pid!)
        if (!project) {
          sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${branchesMatch.pid}`)
          return
        }
        const branches = listGitBranches(project.workspace_path)
        sendJson(res, 200, { projectId: project.id, activeBranch: project.active_branch, branches })
        return
      }

      // POST /api/fde/projects/:pid/branches
      if (branchesMatch && method === 'POST') {
        if (!enforcePermission(req, res, 'project:write')) return
        const project = fde.store.getProject(branchesMatch.pid!)
        if (!project) {
          sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${branchesMatch.pid}`)
          return
        }
        const body = await readJsonBody<{ name?: string; branchName?: string; baseBranch?: string }>(req)
        if (rejectEmpIdSpoofing(body, res)) return
        const idempKey = extractIdempotencyKey(req, body)
        const idempScope = `POST:/api/fde/projects/${project.id}/branches`
        if (replayIdempotentIfExists(res, fde.store, idempScope, idempKey)) return
        const name = (body.name ?? body.branchName ?? '').trim()
        if (!name) {
          sendError(res, 400, 'VALIDATION_ERROR', '缺少分支名 name')
          return
        }
        const branch = createGitBranch(project.workspace_path, name, body.baseBranch)
        fde.store.updateProjectBranch(project.id, branch.name)
        sendIdempotentJson(res, 201, { branch }, fde.store, idempScope, idempKey)
        return
      }

      // POST /api/fde/projects/:pid/branches/checkout
      const checkoutMatch = matchRoute(pathname, '/api/fde/projects/:pid/branches/checkout')
      if (checkoutMatch && method === 'POST') {
        if (!enforcePermission(req, res, 'project:write')) return
        const project = fde.store.getProject(checkoutMatch.pid!)
        if (!project) {
          sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${checkoutMatch.pid}`)
          return
        }
        const body = await readJsonBody<{ name?: string; createIfMissing?: boolean }>(req)
        if (rejectEmpIdSpoofing(body, res)) return
        const target = (body.name ?? '').trim()
        if (!target) {
          sendError(res, 400, 'VALIDATION_ERROR', '缺少分支名 name')
          return
        }
        const existing = listGitBranches(project.workspace_path)
        const exists = existing.some((b) => b.name === target)
        const branch = exists
          ? checkoutGitBranch(project.workspace_path, target)
          : body.createIfMissing
            ? createGitBranch(project.workspace_path, target)
            : (() => {
                throw new Error(`分支不存在: ${target}`)
              })()
        const updatedProject = fde.store.updateProjectBranch(project.id, branch.name)
        sendJson(res, 200, {
          branch,
          project: updatedProject,
          branches: listGitBranches(project.workspace_path),
        })
        return
      }

      // POST /api/fde/projects/:pid/branches/:bid/merge
      const mergeMatch = matchRoute(pathname, '/api/fde/projects/:pid/branches/:bid/merge')
      if (mergeMatch && method === 'POST') {
        if (!enforcePermission(req, res, 'branch:merge')) return
        const project = fde.store.getProject(mergeMatch.pid!)
        if (!project) {
          sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${mergeMatch.pid}`)
          return
        }
        const body = await readJsonBody<{ targetBranch?: string }>(req)
        if (rejectEmpIdSpoofing(body, res)) return
        const result = mergeGitBranch(
          project.workspace_path,
          mergeMatch.bid!,
          body.targetBranch ?? 'main',
        )
        fde.store.updateProjectBranch(project.id, result.targetBranch)
        sendJson(res, 200, result)
        return
      }

      // GET /api/fde/llm-profiles
      if (method === 'GET' && pathname === '/api/fde/llm-profiles') {
        const profiles = fde.store.listLlmProfiles().map((p) => toLlmProfileView(p, fde.vault))
        const paged = paginateItems(profiles, url)
        sendJson(res, 200, { profiles: paged.items, ...paged })
        return
      }

      // POST /api/fde/llm-profiles
      if (method === 'POST' && pathname === '/api/fde/llm-profiles') {
        if (!enforcePermission(req, res, 'llm:manage')) return
        const body = await readJsonBody(req)
        if (rejectEmpIdSpoofing(body, res)) return
        const idempKey = extractIdempotencyKey(req, body)
        const idempScope = 'POST:/api/fde/llm-profiles'
        if (replayIdempotentIfExists(res, fde.store, idempScope, idempKey)) return
        const parsed = CreateLlmProfileInputSchema.safeParse(body)
        if (!parsed.success) {
          sendError(res, 400, 'VALIDATION_ERROR', '参数校验失败', {
            fields: parsed.error.flatten(),
          })
          return
        }
        try {
          assertSafeIntranetUrl(parsed.data.baseUrl)
        } catch (e) {
          sendError(res, 400, 'UNSAFE_URL', e instanceof Error ? e.message : '不允许的模型端点地址')
          return
        }
        const { ref } = fde.vault.store(parsed.data.apiKey)
        const created = fde.store.createLlmProfile({
          name: parsed.data.name,
          role: parsed.data.role,
          provider: parsed.data.provider,
          baseUrl: parsed.data.baseUrl,
          modelName: parsed.data.modelName,
          credentialRef: ref,
        })
        sendIdempotentJson(
          res,
          201,
          { profile: toLlmProfileView(created, fde.vault) },
          fde.store,
          idempScope,
          idempKey,
        )
        return
      }

      // PUT / DELETE /api/fde/llm-profiles/:id
      const singleLlmMatch = matchRoute(pathname, '/api/fde/llm-profiles/:id')
      if (singleLlmMatch && (method === 'PUT' || method === 'DELETE')) {
        if (!enforcePermission(req, res, 'llm:manage')) return
        const existing = fde.store.getLlmProfile(singleLlmMatch.id!)
        if (!existing) {
          sendError(res, 404, 'LLM_PROFILE_NOT_FOUND', `算力配置不存在: ${singleLlmMatch.id}`)
          return
        }
        if (method === 'DELETE') {
          const ok = fde.store.deleteLlmProfile(existing.id)
          sendJson(res, 200, { ok, deletedId: existing.id })
          return
        }
        const body = await readJsonBody(req)
        if (rejectEmpIdSpoofing(body, res)) return
        const parsed = UpdateLlmProfileInputSchema.safeParse(body)
        if (!parsed.success) {
          sendError(res, 400, 'VALIDATION_ERROR', '模型配置更新校验失败', {
            fields: parsed.error.flatten(),
          })
          return
        }
        if (parsed.data.baseUrl) {
          try {
            assertSafeIntranetUrl(parsed.data.baseUrl)
          } catch (e) {
            sendError(res, 400, 'UNSAFE_URL', e instanceof Error ? e.message : '不允许的模型端点地址')
            return
          }
        }
        let credentialRef: string | undefined
        if (parsed.data.apiKey && parsed.data.apiKey.trim().length > 0) {
          credentialRef = fde.vault.store(parsed.data.apiKey.trim()).ref
        }
        const updated = fde.store.updateLlmProfile(existing.id, {
          name: parsed.data.name,
          role: parsed.data.role,
          provider: parsed.data.provider,
          baseUrl: parsed.data.baseUrl,
          modelName: parsed.data.modelName,
          credentialRef,
        })
        sendJson(res, 200, { profile: updated ? toLlmProfileView(updated, fde.vault) : null })
        return
      }

      // POST /api/fde/llm-profiles/:id/probe
      const probeMatch = matchRoute(pathname, '/api/fde/llm-profiles/:id/probe')
      if (probeMatch && method === 'POST') {
        if (!enforcePermission(req, res, 'llm:probe')) return
        const profile = fde.store.getLlmProfile(probeMatch.id!)
        if (!profile) {
          sendError(res, 404, 'LLM_PROFILE_NOT_FOUND', `算力配置不存在: ${probeMatch.id}`)
          return
        }
        const body = await readJsonBody<{ timeoutMs?: number }>(req)
        const apiKey = fde.vault.resolve(profile.credential_ref) ?? ''
        const capabilities = await probeIntranetLlm({
          baseUrl: profile.base_url,
          modelName: profile.model_name,
          apiKey,
          timeoutMs: body.timeoutMs ?? 3000,
          ...(fde.fetchImpl ? { fetchImpl: fde.fetchImpl } : {}),
        })
        const updated = fde.store.updateLlmProbeResult(profile.id, capabilities)!
        sendJson(res, 200, {
          profile: toLlmProfileView(updated, fde.vault),
          capabilities,
          ttftMs: capabilities.ttftMs ?? 0,
          latencyMs: capabilities.totalMs ?? capabilities.ttftMs ?? 0,
        })
        return
      }

      // POST /api/fde/llm-profiles/route
      if (method === 'POST' && pathname === '/api/fde/llm-profiles/route') {
        const body = await readJsonBody<{ task?: FdeTaskKind; requireTools?: boolean }>(req)
        const task = body.task ?? 'tool_execution'
        const decision = selectIntranetLlmProfile(
          fde.store.listLlmProfiles(),
          task,
          body.requireTools !== undefined ? { requireTools: body.requireTools } : undefined,
        )
        if (!decision) {
          sendError(
            res,
            422,
            'NO_ELIGIBLE_MODEL',
            '未找到满足条件的可用内网模型（例如：当前任务需要原生 tool_calls，但所有模型均不支持或不可达）',
          )
          return
        }
        sendJson(res, 200, {
          slot: decision.slot,
          reason: decision.reason,
          compactionThreshold: decision.compactionThreshold,
          profile: toLlmProfileView(decision.profile, fde.vault),
        })
        return
      }

      if (await handleBridgeRoutes(fde, method, pathname, req, res)) {
        return
      }

      if (await handlePhase4Routes(fde, method, pathname, req, res)) {
        return
      }

      if (await handleArtifactRoutes(fde, method, pathname, req, res)) {
        return
      }

      if (await handleSprint2Routes(fde, method, pathname, req, res)) {
        return
      }

      if (await handleSprint3Routes(fde, method, pathname, req, res)) {
        return
      }

      if (await handlePhase2Routes(fde, method, pathname, req, res)) {
        return
      }

      sendError(res, 404, 'ROUTE_NOT_FOUND', `未找到 FDE 接口: ${method} ${pathname}`)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      sendError(res, 500, 'INTERNAL_ERROR', message)
    }
  }
}

export function createDefaultFdeContext(options?: {
  dataDir?: string
  workspacesRoot?: string
  mode?: WorkbenchMode
  hostBridge?: IFdeHostBridge
  fetchImpl?: typeof fetch
}): FdeServerContext {
  const dshHome = process.env.DSH_HOME ?? join(process.cwd(), '.dsh-home')
  // Prioritize external FDE_DATA_DIR so DSH program directory upgrades never touch FDE state
  const envDataDir = process.env.FDE_DATA_DIR?.trim()
  const dataDir = options?.dataDir ?? (envDataDir || join(dshHome, 'fde-workbench'))
  const workspacesRoot = options?.workspacesRoot ?? join(dataDir, 'workspaces')
  const mode = options?.mode ?? resolveWorkbenchMode()
  const store = new FdeWorkbenchStore(join(dataDir, 'fde-workbench.sqlite3'))
  const vault = new EncryptedCredentialVault({ vaultDir: join(dataDir, 'vault') })
  const hostBridge =
    options?.hostBridge ?? createStandaloneHostBridge({ dataDir, dshHome })
  return {
    store,
    vault,
    workspacesRoot,
    mode,
    hostBridge,
    ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  }
}
