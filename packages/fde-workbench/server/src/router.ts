import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import {
  CreateLlmProfileInputSchema,
  CreateProjectInputSchema,
  EncryptedCredentialVault,
  FdeWorkbenchStore,
  assertSafeIntranetUrl,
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
import { matchRoute, readJsonBody, sendJson } from './http.ts'
import { handleSprint2Routes } from './routes-sprint2.ts'
import { handleSprint3Routes } from './routes-sprint3.ts'
import { handlePhase2Routes } from './routes-phase2.ts'

export interface FdeServerContext {
  store: FdeWorkbenchStore
  vault: EncryptedCredentialVault
  workspacesRoot: string
  mode: WorkbenchMode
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
          sprint: 'phase1-sprint1',
          workspacesRoot: fde.workspacesRoot,
        })
        return
      }

      // GET /api/fde/projects
      if (method === 'GET' && pathname === '/api/fde/projects') {
        sendJson(res, 200, { projects: fde.store.listProjects() })
        return
      }

      // POST /api/fde/projects
      if (method === 'POST' && pathname === '/api/fde/projects') {
        const body = await readJsonBody(req)
        const parsed = CreateProjectInputSchema.safeParse(body)
        if (!parsed.success) {
          sendJson(res, 400, { error: '参数校验失败', details: parsed.error.flatten() })
          return
        }
        const existing = fde.store.getProject(parsed.data.slug)
        if (existing) {
          sendJson(res, 409, { error: `项目 slug 已存在: ${parsed.data.slug}` })
          return
        }
        // Always allocate workspace under server-controlled workspacesRoot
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
        })
        sendJson(res, 201, { project, scaffold, git: gitInfo })
        return
      }

      // GET /api/fde/projects/:pid/branches
      const branchesMatch = matchRoute(pathname, '/api/fde/projects/:pid/branches')
      if (branchesMatch && method === 'GET') {
        const project = fde.store.getProject(branchesMatch.pid!)
        if (!project) {
          sendJson(res, 404, { error: `项目不存在: ${branchesMatch.pid}` })
          return
        }
        const branches = listGitBranches(project.workspace_path)
        sendJson(res, 200, { projectId: project.id, activeBranch: project.active_branch, branches })
        return
      }

      // POST /api/fde/projects/:pid/branches
      if (branchesMatch && method === 'POST') {
        const project = fde.store.getProject(branchesMatch.pid!)
        if (!project) {
          sendJson(res, 404, { error: `项目不存在: ${branchesMatch.pid}` })
          return
        }
        const body = await readJsonBody<{ name?: string; baseBranch?: string }>(req)
        if (!body.name) {
          sendJson(res, 400, { error: '缺少分支名 name' })
          return
        }
        const branch = createGitBranch(project.workspace_path, body.name, body.baseBranch)
        fde.store.updateProjectBranch(project.id, branch.name)
        sendJson(res, 201, { branch })
        return
      }

      // POST /api/fde/projects/:pid/branches/:bid/merge
      const mergeMatch = matchRoute(pathname, '/api/fde/projects/:pid/branches/:bid/merge')
      if (mergeMatch && method === 'POST') {
        const project = fde.store.getProject(mergeMatch.pid!)
        if (!project) {
          sendJson(res, 404, { error: `项目不存在: ${mergeMatch.pid}` })
          return
        }
        const body = await readJsonBody<{ targetBranch?: string }>(req)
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
        sendJson(res, 200, { profiles })
        return
      }

      // POST /api/fde/llm-profiles
      if (method === 'POST' && pathname === '/api/fde/llm-profiles') {
        const body = await readJsonBody(req)
        const parsed = CreateLlmProfileInputSchema.safeParse(body)
        if (!parsed.success) {
          sendJson(res, 400, { error: '参数校验失败', details: parsed.error.flatten() })
          return
        }
        try {
          assertSafeIntranetUrl(parsed.data.baseUrl)
        } catch (e) {
          sendJson(res, 400, { error: e instanceof Error ? e.message : '不允许的模型端点地址' })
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
        sendJson(res, 201, { profile: toLlmProfileView(created, fde.vault) })
        return
      }

      // POST /api/fde/llm-profiles/:id/probe
      const probeMatch = matchRoute(pathname, '/api/fde/llm-profiles/:id/probe')
      if (probeMatch && method === 'POST') {
        const profile = fde.store.getLlmProfile(probeMatch.id!)
        if (!profile) {
          sendJson(res, 404, { error: `算力配置不存在: ${probeMatch.id}` })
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
          sendJson(res, 422, {
            error: '未找到满足条件的可用内网模型（例如：当前任务需要原生 tool_calls，但所有模型均不支持或不可达）',
          })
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

      if (await handleSprint2Routes(fde, method, pathname, req, res)) {
        return
      }

      if (await handleSprint3Routes(fde, method, pathname, req, res)) {
        return
      }

      if (await handlePhase2Routes(fde, method, pathname, req, res)) {
        return
      }

      sendJson(res, 404, { error: `未找到 FDE 接口: ${method} ${pathname}` })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      sendJson(res, 500, { error: message })
    }
  }
}

export function createDefaultFdeContext(options?: {
  dataDir?: string
  workspacesRoot?: string
  mode?: WorkbenchMode
}): FdeServerContext {
  const dshHome = process.env.DSH_HOME ?? join(process.cwd(), '.dsh-home')
  const dataDir = options?.dataDir ?? join(dshHome, 'fde-workbench')
  const workspacesRoot = options?.workspacesRoot ?? join(dataDir, 'workspaces')
  const mode = options?.mode ?? resolveWorkbenchMode()
  const store = new FdeWorkbenchStore(join(dataDir, 'fde-workbench.sqlite3'))
  const vault = new EncryptedCredentialVault({ vaultDir: join(dataDir, 'vault') })
  return { store, vault, workspacesRoot, mode }
}
