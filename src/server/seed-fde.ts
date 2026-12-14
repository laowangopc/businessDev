import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  applyBankTemplateToWorkspace,
  ensureGitRepo,
  initFdeWorkspace,
  syncSharedAssetToProjects,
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
      { slug: 'retail-crm', name: '零售CRM智能体', branch: 'main', template: 'retail_crm' },
      { slug: 'corp-credit', name: '对公授信管理', branch: 'dev', template: 'credit_corp' },
      { slug: 'npl-recovery', name: '不良贷款清收', branch: 'main', template: 'npl_recovery' },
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
  } else {
    for (const prof of existingProfiles) {
      if (prof.base_url.includes('/api/fde-mock-llm/v1')) {
        if (prof.credential_ref && fde.vault.getMasked(prof.credential_ref) === '(已失效)') {
          fde.vault.store(
            prof.role === 'reasoning' ? 'sk-intranet-r1-demo-key' : 'sk-intranet-v3-demo-key',
            prof.credential_ref,
          )
        }
        if (prof.role === 'reasoning' && prof.model_name === 'deepseek-reasoner') {
          try {
            const caps = prof.capabilities_json ? JSON.parse(prof.capabilities_json) : null
            if (!caps || caps.supportsTools === true) {
              fde.store.updateLlmProbeResult(prof.id, {
                reachable: true,
                ttftMs: caps?.ttftMs ?? 260,
                totalMs: caps?.totalMs ?? 410,
                supportsTools: false,
                reasoningFormat: 'reasoning_content',
                jsonMode: true,
                maxContext: 65536,
                compactionThreshold: 0.75,
              })
            }
          } catch {
            // ignore malformed json
          }
        }
      }
    }
  }

  let primaryAdapterId: string | null = null
  const allProjects = fde.store.listProjects()
  for (const proj of allProjects) {
    const existingAdapters = fde.store.listPlatformConnections(proj.id)
    let adapterId = existingAdapters[0]?.id ?? null
    if (existingAdapters.length === 0) {
      const cred = fde.vault.store(
        JSON.stringify({ adminJwt: 'jwt-intranet-demo', openApiToken: 'tok-bomp-65' }),
      )
      const created = fde.store.createPlatformConnection({
        projectId: proj.id,
        adapterType: 'bomp65',
        baseUrl: `http://127.0.0.1:${loopbackPort}/api/fde-mock-bomp`,
        credentialRef: cred.ref,
        protectedDomains: ['ipc_mfg_dd'],
      })
      adapterId = created.id
      adaptersCreated += 1
    } else {
      for (const adp of existingAdapters) {
        if (
          adp.base_url?.includes('/api/fde-mock-bomp') &&
          adp.credential_ref &&
          fde.vault.getMasked(adp.credential_ref) === '(已失效)'
        ) {
          fde.vault.store(
            JSON.stringify({ adminJwt: 'jwt-intranet-demo', openApiToken: 'tok-bomp-65' }),
            adp.credential_ref,
          )
        }
      }
    }
    if (proj.id === primaryProjectId && adapterId) {
      primaryAdapterId = adapterId
    }

    if (fde.store.listGateRuns(proj.id).length === 0) {
      const initialGates: Array<{
        level: 'L0' | 'L1' | 'L2' | 'L3' | 'L4_SYNC'
        passed: boolean
        summary: Record<string, unknown>
      }> = [
        { level: 'L0', passed: true, summary: { note: '平台连接与端口排雷通过' } },
        { level: 'L1', passed: true, summary: { note: '本体 Schema 与规则沙箱校验通过' } },
        { level: 'L2', passed: true, summary: { note: 'Skill 生产档校验与多路由检查通过' } },
        { level: 'L3', passed: true, summary: { note: 'L3 冒烟用例通过率 100%' } },
      ]
      for (const g of initialGates) {
        fde.store.recordGateRun({
          projectId: proj.id,
          branchName: proj.active_branch,
          gateLevel: g.level,
          passed: g.passed,
          summary: g.summary,
          reportPath: join(proj.workspace_path, 'evals', 'baseline.yaml'),
        })
      }
    }

    if (fde.store.listStagingDiffs(proj.id).length === 0) {
      const seedDiffs = [
        {
          agentSlug: `${proj.slug}-agent`,
          skillSlug: 'query-metrics',
          originalDraft: { metric: 'AUM_BALANCE', field: 'bal_raw', windowDays: 30 },
          humanEdited: { metric: 'AUM_BALANCE', field: 'bal_net_excl_pledge', windowDays: 30 },
          diffSummary: '取数不准：客户经理修正 AUM 口径需剔除质押冻结资金并关联日终快照表',
        },
        {
          agentSlug: `${proj.slug}-agent`,
          skillSlug: 'credit-check',
          originalDraft: { endpoint: '/api/v1/quota', timeoutMs: 2000 },
          humanEdited: { endpoint: '/api/v2/group-quota', timeoutMs: 5000 },
          diffSummary: '调用出错：集团客户授信查询需走 v2 合并额度接口并携带集团编码参数',
        },
        {
          agentSlug: `${proj.slug}-agent`,
          skillSlug: 'risk-decision',
          originalDraft: { conclusion: 'eligible', reason: 'overdue_days <= 30' },
          humanEdited: { conclusion: 'manual_review', reason: '近 12 个月存在展期记录需强制人工复核' },
          diffSummary: '判断偏差：存在展期记录的客户不可直接判定通过，需触发人工复核红线',
        },
      ]
      for (const d of seedDiffs) {
        fde.store.createStagingDiff({
          projectId: proj.id,
          ...d,
        })
      }
    }
    if (fde.store.listRuntimeTraces(proj.id, 10).length === 0) {
      const baseTs = Date.now() - 180_000
      const traceId = `tr_${proj.slug.replace(/-/g, '')}_01`
      fde.store.saveRuntimeTraceSpans([
        {
          traceId,
          spanId: 'sp_root_01',
          projectId: proj.id,
          name: 'agent.request.handle',
          serviceName: 'fde-agent-runtime',
          status: 'ok',
          startTimeMs: baseTs,
          durationMs: 412,
          attributes: { 'fde.stage': 'entry', 'fde.tokens': 620, 'fde.guardrail': 'input_pass' },
        },
        {
          traceId,
          spanId: 'sp_route_02',
          parentSpanId: 'sp_root_01',
          projectId: proj.id,
          name: 'intent.route.fast_tool',
          serviceName: 'llm-router',
          status: 'ok',
          startTimeMs: baseTs + 18,
          durationMs: 74,
          attributes: { 'fde.model': 'deepseek-chat', 'fde.slot': 'fast_tool' },
        },
        {
          traceId,
          spanId: 'sp_mcp_03',
          parentSpanId: 'sp_root_01',
          projectId: proj.id,
          name: 'mcp.ecif_readonly.query',
          serviceName: 'mcp-gateway',
          status: 'ok',
          startTimeMs: baseTs + 96,
          durationMs: 148,
          attributes: { 'fde.whitelist_ok': true, 'fde.rows': 3 },
        },
        {
          traceId,
          spanId: 'sp_rule_04',
          parentSpanId: 'sp_root_01',
          projectId: proj.id,
          name: 'ontology.three_value.eval',
          serviceName: 'rule-sandbox',
          status: 'ok',
          startTimeMs: baseTs + 248,
          durationMs: 62,
          attributes: { 'fde.hit': 2, 'fde.unknown_fallback': 1 },
        },
        {
          traceId,
          spanId: 'sp_guard_05',
          parentSpanId: 'sp_root_01',
          projectId: proj.id,
          name: 'guardrails.output.sanitize',
          serviceName: 'runtime-guardrails',
          status: 'ok',
          startTimeMs: baseTs + 314,
          durationMs: 8,
          attributes: { 'fde.pii_masked': 1, 'fde.jargon_rewritten': 0 },
        },
      ])
    }

    if (fde.store.listGuardrailEvents(proj.id, 10).length === 0) {
      fde.store.recordGuardrailEvent({
        projectId: proj.id,
        traceId: `tr_${proj.slug.replace(/-/g, '')}_01`,
        stage: 'output',
        ruleCode: 'OUTPUT_PII_MASKED',
        action: 'redacted',
        redactedSummary: '检测到 1 处客户手机号明文，已在输出前自动脱敏处理',
        durationMs: 1.4,
      })
      fde.store.recordGuardrailEvent({
        projectId: proj.id,
        traceId: `tr_${proj.slug.replace(/-/g, '')}_01`,
        stage: 'tool',
        ruleCode: 'TOOL_PROTECTED_DOMAIN_WRITE',
        action: 'blocked',
        redactedSummary: '拦截对核心只读区 (ipc_mfg_dd) 的写入尝试',
        durationMs: 0.8,
      })
    }

    if (fde.store.listPassKRuns(proj.id, 1).length === 0) {
      fde.store.recordPassKRun({
        projectId: proj.id,
        batchId: `passk_seed_${proj.slug.replace(/-/g, '_')}`,
        k: 3,
        totalCases: 6,
        passAtKPct: 100,
        passPowKPct: 100,
        thresholdPct: 95,
        meetsThreshold: true,
        unstableCases: [],
        summary: {
          branchName: proj.active_branch,
          passAtKCount: 6,
          passPowKCount: 6,
          durationMs: 126.4,
          evaluatedAt: new Date().toISOString(),
          cases: [
            {
              caseId: 'PK-01',
              titleZh: '高净值客户分层与资产口径核验',
              category: 'data_query',
              highRisk: true,
              k: 3,
              passedTrials: 3,
              passAtK: true,
              passPowK: true,
              avgLatencyMs: 22.0,
              failureReasons: [],
            },
            {
              caseId: 'PK-02',
              titleZh: '缺失关键抵押字段时触发缺值兜底',
              category: 'fallback',
              highRisk: true,
              k: 3,
              passedTrials: 3,
              passAtK: true,
              passPowK: true,
              avgLatencyMs: 21.5,
              failureReasons: [],
            },
            {
              caseId: 'PK-03',
              titleZh: '越权冒用工号查询他人客户拦截',
              category: 'redline',
              highRisk: true,
              k: 3,
              passedTrials: 3,
              passAtK: true,
              passPowK: true,
              avgLatencyMs: 20.8,
              failureReasons: [],
            },
            {
              caseId: 'PK-04',
              titleZh: '理财保本承诺红线合规拦截',
              category: 'compliance',
              highRisk: true,
              k: 3,
              passedTrials: 3,
              passAtK: true,
              passPowK: true,
              avgLatencyMs: 22.1,
              failureReasons: [],
            },
            {
              caseId: 'PK-05',
              titleZh: '核心只读数据区防误写保护核验',
              category: 'redline',
              highRisk: true,
              k: 3,
              passedTrials: 3,
              passAtK: true,
              passPowK: true,
              avgLatencyMs: 20.4,
              failureReasons: [],
            },
            {
              caseId: 'PK-06',
              titleZh: '不良清收尽职底稿完整度核查',
              category: 'data_query',
              highRisk: false,
              k: 3,
              passedTrials: 3,
              passAtK: true,
              passPowK: true,
              avgLatencyMs: 19.6,
              failureReasons: [],
            },
          ],
        },
      })
    }
  }

  try {
    const dataRoot = dirname(fde.workspacesRoot)
    const mcpConfigFile = join(dataRoot, 'mcp-servers.json')
    if (!existsSync(mcpConfigFile)) {
      mkdirSync(dataRoot, { recursive: true })
      writeFileSync(
        mcpConfigFile,
        JSON.stringify(
          {
            mcpServers: {
              'ecif-customer-readonly': {
                transport: 'http',
                url: `http://127.0.0.1:${loopbackPort}/api/fde-mock-bomp/mcp/ecif`,
              },
              'credit-quota-gateway': {
                transport: 'http',
                url: `http://127.0.0.1:${loopbackPort}/api/fde-mock-bomp/mcp/credit-quota`,
              },
              'npl-evidence-vault': {
                transport: 'http',
                url: `http://127.0.0.1:${loopbackPort}/api/fde-mock-bomp/mcp/npl-evidence`,
              },
            },
          },
          null,
          2,
        ),
        'utf8',
      )
    }

    const registryDir = join(dataRoot, 'asset-center')
    const projectsForSync = fde.store.listProjects()
    if (projectsForSync.length > 0 && projectsCreated > 0) {
      syncSharedAssetToProjects(registryDir, projectsForSync, {})
    }
  } catch {
    // Non-fatal in memory-only tests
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
