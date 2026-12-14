import { join } from 'node:path'
import {
  applyBankTemplateToWorkspace,
  ensureGitRepo,
  initFdeWorkspace,
} from '@deepseek-ai/dsh-fde-workbench-core'
import type { FdeServerContext } from '@deepseek-ai/dsh-fde-workbench-server'
import { EMPLOYEES } from '../../packages/client/ui-smart-secretary/src/client/demo-data.ts'

export interface SeedSummary {
  projectsCreated: number
  profilesCreated: number
  adaptersCreated: number
  primaryProjectId: string
  primaryAdapterId: string | null
}

/**
 * Seed initial banking FDE projects, intranet LLM profiles, and a BOMP 6.5
 * platform adapter when the SQLite store is empty, so every interactive control
 * in FdeStudioWorkbench hits real persisted workspace records.
 */
export function seedFdeWorkbench(fde: FdeServerContext, loopbackPort = 3000): SeedSummary {
  let projectsCreated = 0
  let profilesCreated = 0
  let adaptersCreated = 0

  const existingProjects = fde.store.listProjects()
  let primaryProjectId = fde.store.getProject('retail-crm')?.id ?? existingProjects[0]?.id ?? ''

  if (existingProjects.length === 0) {
    const seeds = [
      { slug: 'retail-crm', name: '零售CRM智能体', branch: 'main', template: 'retail-wealth-crm' },
      { slug: 'corp-credit', name: '对公授信管理', branch: 'dev', template: 'corporate-credit-review' },
      { slug: 'npl-recovery', name: '不良贷款清收', branch: 'main', template: 'npl-collection' },
    ] as const

    for (const item of seeds) {
      const workspacePath = join(fde.workspacesRoot, item.slug)
      initFdeWorkspace(workspacePath, { slug: item.slug, name: item.name })
      try {
        applyBankTemplateToWorkspace(workspacePath, item.template)
      } catch {
        // Template optional if id differs
      }
      ensureGitRepo(workspacePath)
      const created = fde.store.createProject({
        slug: item.slug,
        name: item.name,
        workspacePath,
        activeBranch: item.branch,
      })
      if (!primaryProjectId) {
        primaryProjectId = created.id
      }
      projectsCreated += 1
    }
  }

  const existingProfiles = fde.store.listLlmProfiles()
  if (existingProfiles.length === 0) {
    const v3Cred = fde.vault.store('sk-intranet-v3-demo-key')
    const v3 = fde.store.createLlmProfile({
      name: 'DeepSeek-V3-0324 (工具执行)',
      role: 'fast_tool',
      provider: 'deepseek',
      baseUrl: `http://127.0.0.1:${loopbackPort}/api/fde-mock-llm/v1`,
      modelName: 'deepseek-chat',
      credentialRef: v3Cred.ref,
    })
    fde.store.updateLlmProbeResult(v3.id, {
      reachable: true,
      ttftMs: 180,
      totalMs: 245,
      supportsTools: true,
      reasoningFormat: 'none',
      jsonMode: true,
      maxContext: 65536,
      compactionThreshold: 0.8,
    })

    const r1Cred = fde.vault.store('sk-intranet-r1-demo-key')
    const r1 = fde.store.createLlmProfile({
      name: 'DeepSeek-R1-Distill-70B (推理路由)',
      role: 'reasoning',
      provider: 'deepseek',
      baseUrl: `http://127.0.0.1:${loopbackPort}/api/fde-mock-llm/v1`,
      modelName: 'deepseek-reasoner',
      credentialRef: r1Cred.ref,
    })
    fde.store.updateLlmProbeResult(r1.id, {
      reachable: true,
      ttftMs: 260,
      totalMs: 410,
      supportsTools: false,
      reasoningFormat: 'reasoning_content',
      jsonMode: true,
      maxContext: 65536,
      compactionThreshold: 0.75,
    })
    profilesCreated += 2
  }

  let primaryAdapterId: string | null = null
  if (primaryProjectId) {
    const existingAdapters = fde.store.listPlatformConnections(primaryProjectId)
    if (existingAdapters.length === 0) {
      const cred = fde.vault.store(
        JSON.stringify({ adminJwt: 'jwt-intranet-demo', openApiToken: 'tok-bomp-65' }),
      )
      const created = fde.store.createPlatformConnection({
        projectId: primaryProjectId,
        adapterType: 'bomp65',
        baseUrl: `http://127.0.0.1:${loopbackPort}/api/fde-mock-bomp`,
        credentialRef: cred.ref,
        protectedDomains: ['ipc_mfg_dd'],
      })
      primaryAdapterId = created.id
      adaptersCreated += 1
    } else {
      primaryAdapterId = existingAdapters[0]?.id ?? null
    }
  }

  return {
    projectsCreated,
    profilesCreated,
    adaptersCreated,
    primaryProjectId,
    primaryAdapterId,
  }
}

export interface ExpertApiRecord {
  expertId: string
  expertCode: string
  name: string
  expertType: string
  description: string
  persona: string
  status: string
  version: string
  department: string
  owner: string
  updatedAt: string
  skills: ReadonlyArray<{ skillId: string }>
}

/**
 * Format the built-in Smart Secretary digital employees into the exact
 * `{ code: 200, data: { records } }` envelope expected by `expert-catalog.ts`.
 */
export function buildExpertCatalogPayload(): {
  code: number
  message: string
  data: { records: ExpertApiRecord[] }
} {
  const records: ExpertApiRecord[] = EMPLOYEES.map((emp, idx) => ({
    expertId: emp.id,
    expertCode: `EMP-${String(idx + 1).padStart(3, '0')}`,
    name: emp.name,
    expertType: emp.category,
    description: emp.summary,
    persona: `专注${emp.category}场景的银行数字员工，擅长${emp.tags.join('、')}。`,
    status: '已发布',
    version: emp.version,
    department: emp.owner,
    owner: emp.owner,
    updatedAt: emp.updatedAt,
    skills: emp.tags.map((tag) => ({ skillId: tag })),
  }))

  return {
    code: 200,
    message: 'ok',
    data: { records },
  }
}
