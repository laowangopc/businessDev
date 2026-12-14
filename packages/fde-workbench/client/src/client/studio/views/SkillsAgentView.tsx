import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  CheckCircle2,
  GitCompare,
  Layers,
  PackageCheck,
  Plug,
  Plus,
  RefreshCw,
  Route,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react'
import { apiRequest, type ProjectRecord } from '../../studio-api/fde.ts'
import {
  fetchAssetCenter,
  fetchMcpServers,
  loadWorkspaceArtifact,
  publishAssetVersion,
  saveWorkspaceArtifact,
  syncAssetCenter,
  type AssetCenterSummary,
  type McpServerItem,
} from '../../studio-api/studio-bridge.ts'
import { AutoFixModal } from '../AutoFixModal.tsx'
import { StudioDrawer } from '../StudioDrawer.tsx'
import type { StudioLocaleCode } from '../StudioModal.tsx'
import type { FdeCopy } from '../i18n.ts'
import type { FdePermission, FdeUserRole } from '../rbac-client.ts'

export interface SkillsAgentViewProps {
  locale: StudioLocaleCode
  copy: FdeCopy
  activeRole: FdeUserRole
  activeProject: ProjectRecord | null
  guardPermission: (perm: FdePermission) => boolean
  onNotify: (msg: string, tone?: 'success' | 'info' | 'warning') => void
}

interface SkillRow {
  slug: string
  nameZh: string
  nameEn: string
  version: string
  sharedScript: string
  triggers: number
  status: 'ok' | 'drift'
}

interface SkillContractConfig {
  ontoDeps: string
  slaBudgetMs: number
  degradeStrategy: 'UNKNOWN_FALLBACK' | 'HUMAN_HANDOFF' | 'READONLY_CACHE'
  complianceDomain: string
  mcpTools?: string[]
}

interface AgentRouteEntry {
  id: string
  intent: string
  skillSlug: string
  priority: number
  fallback: string
}

interface AgentRoutingArtifact {
  routes: AgentRouteEntry[]
  circuitBreaker: {
    maxRetries: number
    timeoutMs: number
    breakerThreshold: number
    fallbackAction: string
  }
}

const ASSEMBLED_SKILLS: readonly SkillRow[] = [
  {
    slug: 'customer-segment-lookup',
    nameZh: '客群分层与资产标签查询',
    nameEn: 'Customer Segment & AUM Lookup',
    version: 'v2.1.0',
    sharedScript: '_shared/db_readonly.py',
    triggers: 14,
    status: 'ok',
  },
  {
    slug: 'npl-evidence-checker',
    nameZh: '不良资产尽职底稿核验',
    nameEn: 'NPL Due-Diligence Evidence Verifier',
    version: 'v2.1.0',
    sharedScript: '_shared/evidence_hash.py',
    triggers: 11,
    status: 'ok',
  },
  {
    slug: 'followup-plan-builder',
    nameZh: '高净值客户跟进计划生成',
    nameEn: 'HNW Follow-Up Plan Builder',
    version: 'v2.1.0',
    sharedScript: '_shared/retry_client.py',
    triggers: 9,
    status: 'drift',
  },
  {
    slug: 'credit-policy-guard',
    nameZh: '授信政策与红线前置拦截',
    nameEn: 'Credit Policy & Redline Guard',
    version: 'v2.1.0',
    sharedScript: '_shared/redline_policy.py',
    triggers: 8,
    status: 'ok',
  },
]

const DEFAULT_AGENT_ROUTING: AgentRoutingArtifact = {
  routes: [
    {
      id: 'rt-1',
      intent: '高净值客群分层与 AUM 查询',
      skillSlug: 'customer-segment-lookup',
      priority: 1,
      fallback: 'UNKNOWN_FALLBACK',
    },
    {
      id: 'rt-2',
      intent: '不良资产抵质押底稿核验',
      skillSlug: 'npl-evidence-checker',
      priority: 1,
      fallback: 'HUMAN_HANDOFF',
    },
    {
      id: 'rt-3',
      intent: '客户授信红线前置校验',
      skillSlug: 'credit-policy-guard',
      priority: 0,
      fallback: 'BLOCK_AND_AUDIT',
    },
  ],
  circuitBreaker: {
    maxRetries: 2,
    timeoutMs: 3500,
    breakerThreshold: 5,
    fallbackAction: '信息缺失时自动兜底提示并转人工复核',
  },
}

const DEFAULT_CONTRACT: SkillContractConfig = {
  ontoDeps: 'retail_crm_dw.dws_cust_aum, ecif_cust_master (READ-ONLY)',
  slaBudgetMs: 1200,
  degradeStrategy: 'UNKNOWN_FALLBACK',
  complianceDomain: 'ipc_mfg_dd (只读保护)',
  mcpTools: ['ecif-customer-readonly'],
}

export function SkillsAgentView({
  locale,
  copy,
  activeProject,
  guardPermission,
  onNotify,
}: SkillsAgentViewProps): ReactNode {
  const [activeTab, setActiveTab] = useState<'drift' | 'route' | 'routing' | 'center'>('drift')
  const [skillSlug, setSkillSlug] = useState('')
  const [busyAction, setBusyAction] = useState<'validate' | 'scan' | 'converge' | 'route' | 'center' | null>(null)
  const [driftCount, setDriftCount] = useState<number>(1)
  const [assetCenter, setAssetCenter] = useState<AssetCenterSummary | null>(null)
  const [auditOutput, setAuditOutput] = useState<{
    action: string
    ok: boolean
    timestamp: string
    payload: string
  } | null>(null)

  // Skill Contract Drawer state
  const [contractsMap, setContractsMap] = useState<Record<string, SkillContractConfig>>({})
  const [contractSkill, setContractSkill] = useState<SkillRow | null>(null)
  const [contractForm, setContractForm] = useState<SkillContractConfig>(DEFAULT_CONTRACT)
  const [savingContract, setSavingContract] = useState(false)

  // Agent Routing & Circuit Breaker state
  const [agentRouting, setAgentRouting] = useState<AgentRoutingArtifact>(DEFAULT_AGENT_ROUTING)
  const [newIntent, setNewIntent] = useState('')
  const [newRouteSkill, setNewRouteSkill] = useState('customer-segment-lookup')
  const [savingRouting, setSavingRouting] = useState(false)

  // Discovered MCP servers & AutoFix modal
  const [mcpServers, setMcpServers] = useState<McpServerItem[]>([])
  const [autoFixOpen, setAutoFixOpen] = useState(false)

  const pid = activeProject?.id

  const refreshAssetCenter = useCallback(async () => {
    const res = await fetchAssetCenter()
    if (res.ok && res.data) {
      setAssetCenter(res.data)
    }
  }, [])

  useEffect(() => {
    void refreshAssetCenter()
    void fetchMcpServers().then((res) => {
      if (res.ok && res.data) {
        setMcpServers(res.data.servers)
      }
    })
  }, [pid, refreshAssetCenter])

  useEffect(() => {
    if (!pid) return
    let mounted = true
    void Promise.all([
      loadWorkspaceArtifact<Record<string, SkillContractConfig>>(pid, 'skill-contracts'),
      loadWorkspaceArtifact<AgentRoutingArtifact>(pid, 'agent-routing'),
    ]).then(([contractsRes, routingRes]) => {
      if (!mounted) return
      setContractsMap(contractsRes.data?.data ?? {})
      setAgentRouting(routingRes.data?.data ?? DEFAULT_AGENT_ROUTING)
    })
    return () => {
      mounted = false
    }
  }, [pid])

  const openContractDrawer = (sk: SkillRow) => {
    setContractSkill(sk)
    setContractForm(contractsMap[sk.slug] ?? DEFAULT_CONTRACT)
  }

  const handleSaveSkillContract = async () => {
    if (!pid || !contractSkill) return
    if (!guardPermission('skills:edit')) return
    setSavingContract(true)
    const nextMap = { ...contractsMap, [contractSkill.slug]: contractForm }
    const res = await saveWorkspaceArtifact(pid, 'skill-contracts', nextMap)
    setSavingContract(false)
    if (res.ok) {
      setContractsMap(nextMap)
      setContractSkill(null)
      onNotify(
        locale === 'zh'
          ? `已保存技能 ${contractSkill.nameZh} 的运行配置`
          : `Saved settings for ${contractSkill.nameEn}`,
        'success',
      )
    } else {
      onNotify(res.message, 'warning')
    }
  }

  const handleSaveAgentRouting = async (next: AgentRoutingArtifact, notice?: string) => {
    if (!pid) return
    if (!guardPermission('skills:edit')) return
    setSavingRouting(true)
    const res = await saveWorkspaceArtifact(pid, 'agent-routing', next)
    setSavingRouting(false)
    if (res.ok) {
      setAgentRouting(next)
      onNotify(
        notice ?? (locale === 'zh' ? '意图分配与异常保护策略已保存' : 'Saved routing & protection policy'),
        'success',
      )
    } else {
      onNotify(res.message, 'warning')
    }
  }

  const handleAddAgentRoute = async () => {
    if (!newIntent.trim()) return
    const next: AgentRoutingArtifact = {
      ...agentRouting,
      routes: [
        ...agentRouting.routes,
        {
          id: `rt-${Date.now()}`,
          intent: newIntent.trim(),
          skillSlug: newRouteSkill,
          priority: agentRouting.routes.length + 1,
          fallback: 'UNKNOWN_FALLBACK',
        },
      ],
    }
    setNewIntent('')
    await handleSaveAgentRouting(next, locale === 'zh' ? '已新增意图分配规则' : 'Added intent route')
  }

  const handlePublishAsset = async (assetId: string) => {
    if (!guardPermission('skills:edit')) return
    setBusyAction('center')
    const res = await publishAssetVersion({
      assetId,
      changelogNote: '跨项目安全基线与合规脱敏规范升级',
    })
    setBusyAction(null)
    if (res.ok && res.data?.summary) {
      setAssetCenter(res.data.summary)
    }
    recordOutput(`POST /asset-center/publish (${assetId})`, res.ok, res.data ?? { error: res.message })
    onNotify(res.message, res.ok ? 'success' : 'warning')
  }

  const handleSyncAllAssets = async (assetId?: string) => {
    if (!guardPermission('skills:edit')) return
    setBusyAction('center')
    const res = await syncAssetCenter(assetId ? { assetId } : {})
    setBusyAction(null)
    if (res.ok && res.data?.summary) {
      setAssetCenter(res.data.summary)
    }
    recordOutput(
      assetId ? `POST /asset-center/sync (${assetId})` : 'POST /asset-center/sync (all)',
      res.ok,
      res.data ?? { error: res.message },
    )
    onNotify(res.message, res.ok ? 'success' : 'warning')
  }

  const recordOutput = (action: string, ok: boolean, data: unknown) => {
    setAuditOutput({
      action,
      ok,
      timestamp: new Date().toLocaleTimeString(),
      payload: typeof data === 'string' ? data : JSON.stringify(data, null, 2),
    })
  }

  const handleValidate = async () => {
    if (!pid) return
    if (!guardPermission('skills:validate')) return
    setBusyAction('validate')
    const slug = skillSlug.trim() || undefined
    const res = await apiRequest(`/projects/${encodeURIComponent(pid)}/skills/validate`, {
      method: 'POST',
      body: { skillSlug: slug },
    })
    setBusyAction(null)
    recordOutput(
      slug ? `POST /skills/validate (${slug})` : 'POST /skills/validate (all)',
      res.ok,
      res.data ?? { error: res.error },
    )
    onNotify(
      res.ok
        ? locale === 'zh'
          ? '技能上线规范核验已完成'
          : 'Skill readiness check complete'
        : res.error ?? (locale === 'zh' ? '核验未通过' : 'Check failed'),
      res.ok ? 'success' : 'warning',
    )
  }

  const handleDriftAction = async (dryRun: boolean) => {
    if (!pid) return
    if (!guardPermission(dryRun ? 'skills:validate' : 'skills:edit')) return
    setBusyAction(dryRun ? 'scan' : 'converge')
    const res = await apiRequest<{
      report?: { drifted?: unknown[] }
      drifted?: unknown[]
      syncedFiles?: unknown[]
    }>(`/projects/${encodeURIComponent(pid)}/skills/converge-scripts`, {
      method: 'POST',
      body: dryRun ? { dryRun: true } : {},
    })
    setBusyAction(null)
    if (res.ok) {
      if (dryRun) {
        const found = Array.isArray(res.data?.report?.drifted)
          ? res.data.report.drifted.length
          : Array.isArray(res.data?.drifted)
            ? res.data.drifted.length
            : 0
        setDriftCount(found)
      } else {
        setDriftCount(0)
      }
    }
    recordOutput(
      dryRun ? 'POST /skills/converge-scripts (dryRun)' : 'POST /skills/converge-scripts (converge)',
      res.ok,
      res.data ?? { error: res.error },
    )
    onNotify(
      res.ok
        ? dryRun
          ? locale === 'zh'
            ? '公共脚本一致性检查已完成'
            : 'Shared script check complete'
          : locale === 'zh'
            ? '公共脚本已一键同步至最新版本'
            : 'Shared scripts synced across skills'
        : res.error ?? (locale === 'zh' ? '操作失败' : 'Action failed'),
      res.ok ? 'success' : 'warning',
    )
  }

  const handleMultiRoute = async () => {
    if (!pid) return
    if (!guardPermission('skills:validate')) return
    setBusyAction('route')
    const res = await apiRequest(`/projects/${encodeURIComponent(pid)}/skills/multi-route`, {
      method: 'POST',
      body: {},
    })
    setBusyAction(null)
    recordOutput('POST /skills/multi-route', res.ok, res.data ?? { error: res.error })
    onNotify(
      res.ok
        ? locale === 'zh'
          ? '多路由冲突交叉检测完成'
          : 'Multi-route conflict check complete'
        : res.error ?? (locale === 'zh' ? '路由检测失败' : 'Route check failed'),
      res.ok ? 'success' : 'warning',
    )
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="fde-kpi-card fde-stagger-1 px-4 py-3">
          <div className="flex items-center justify-between text-[12.5px] font-medium text-slate-500">
            <span>{copy.kpiStandard}</span>
            <span className="fde-kpi-icon fde-kpi-icon--blue" aria-hidden="true">
              <ShieldCheck className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-[22px] font-bold leading-none tracking-tight text-slate-900 tabular-nums">
              v2.1.0
            </span>
            <span className="truncate text-[11.5px] text-slate-500">
              {locale === 'zh' ? '入参校验 · 超时自动降级' : 'Input check · timeout fallback'}
            </span>
          </div>
        </div>

        <div className="fde-kpi-card fde-stagger-2 px-4 py-3">
          <div className="flex items-center justify-between text-[12.5px] font-medium text-slate-500">
            <span>{copy.kpiScriptDrift}</span>
            <span className="fde-kpi-icon fde-kpi-icon--amber" aria-hidden="true">
              <GitCompare className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`text-[22px] font-bold leading-none tracking-tight tabular-nums ${
                driftCount === 0 ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {driftCount}
            </span>
            <span className="truncate text-[11.5px] text-slate-500">
              {driftCount === 0
                ? locale === 'zh'
                  ? '全部公共脚本已同步一致'
                  : 'All shared scripts synced'
                : locale === 'zh'
                  ? '项待同步 · 保持多技能一致'
                  : 'outdated copy · sync needed'}
            </span>
          </div>
        </div>

        <div className="fde-kpi-card fde-stagger-3 px-4 py-3">
          <div className="flex items-center justify-between text-[12.5px] font-medium text-slate-500">
            <span>{locale === 'zh' ? '跨项目能力复用率' : 'Cross-Project Reuse'}</span>
            <span className="fde-kpi-icon fde-kpi-icon--emerald" aria-hidden="true">
              <PackageCheck className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[22px] font-bold leading-none tracking-tight text-slate-900 tabular-nums">
              {assetCenter ? `${assetCenter.reuseRatePct}%` : '68.0%'}
            </span>
            <span className="text-[11.5px] font-medium text-emerald-700 whitespace-nowrap">
              {assetCenter
                ? assetCenter.meetsReuseTarget
                  ? locale === 'zh'
                    ? '已达标 (≥50%)'
                    : 'Target Met'
                  : locale === 'zh'
                    ? '待同步提升'
                    : 'Sync to boost'
                : '35 模板'}
            </span>
            <span className="truncate text-[11.5px] text-slate-400">
              · {assetCenter?.totalTemplateSkills ?? 35} {locale === 'zh' ? '模板' : 'tpl'}
            </span>
          </div>
        </div>
      </div>

      <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
        <section className="fde-surface-card flex flex-col lg:col-span-7">
          <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 px-4 py-2">
            <div className="fde-segmented flex flex-wrap items-center gap-1 rounded-xl p-1">
              <button
                type="button"
                onClick={() => setActiveTab('drift')}
                className={`rounded-lg px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap transition-all duration-150 cursor-pointer ${
                  activeTab === 'drift'
                    ? 'fde-segmented-active font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {copy.tabScriptDrift}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('route')}
                className={`rounded-lg px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap transition-all duration-150 cursor-pointer ${
                  activeTab === 'route'
                    ? 'fde-segmented-active font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {copy.tabMultiRoute}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('routing')}
                className={`rounded-lg px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap transition-all duration-150 cursor-pointer ${
                  activeTab === 'routing'
                    ? 'fde-segmented-active font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {locale === 'zh' ? '路由与异常保护' : 'Routing & Protection'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('center')
                  void refreshAssetCenter()
                }}
                className={`rounded-lg px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap transition-all duration-150 cursor-pointer ${
                  activeTab === 'center'
                    ? 'fde-segmented-active font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {locale === 'zh' ? '跨项目复用中心' : 'Shared Asset Center'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3">
            <input
              type="text"
              value={skillSlug}
              onChange={(e) => setSkillSlug(e.target.value)}
              placeholder={copy.skillSlugPlaceholder}
              aria-label={copy.skillSlugPlaceholder}
              className="dsh-prim-input flex-1 min-w-[180px] font-mono text-[12px]"
            />
            <button
              type="button"
              disabled={busyAction !== null || !pid}
              onClick={() => void handleValidate()}
              className="dsh-prim-btn dsh-prim-btn--primary"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{busyAction === 'validate' ? copy.validating : copy.skillsValidateBtn}</span>
            </button>
            <button
              type="button"
              disabled={!pid}
              onClick={() => setAutoFixOpen(true)}
              className="dsh-prim-btn dsh-prim-btn--outline text-blue-700"
            >
              <Sparkles className="h-3.5 w-3.5 text-blue-600" />
              <span>{locale === 'zh' ? '智能修复' : 'Auto-Fix'}</span>
            </button>
          </div>

          <div key={activeTab} className="fde-tab-enter border-b border-slate-100 bg-slate-50/60 px-5 py-4">
            {activeTab === 'drift' ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="max-w-xl text-[13px] text-slate-600">{copy.driftDesc}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction !== null || !pid}
                    onClick={() => void handleDriftAction(true)}
                    className="dsh-prim-btn dsh-prim-btn--outline"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'scan' ? 'animate-spin' : ''}`} />
                    <span>{copy.scanDrift}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null || !pid}
                    onClick={() => void handleDriftAction(false)}
                    className="dsh-prim-btn dsh-prim-btn--outline text-blue-700"
                  >
                    <Layers className="h-3.5 w-3.5 text-blue-600" />
                    <span>{copy.convergeScripts}</span>
                  </button>
                </div>
              </div>
            ) : activeTab === 'route' ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="max-w-xl text-[13px] text-slate-600">{copy.routeDesc}</p>
                <button
                  type="button"
                  disabled={busyAction !== null || !pid}
                  onClick={() => void handleMultiRoute()}
                  className="dsh-prim-btn dsh-prim-btn--primary"
                >
                  <Route className="h-3.5 w-3.5" />
                  <span>{copy.runMultiRoute}</span>
                </button>
              </div>
            ) : activeTab === 'routing' ? (
              <div className="space-y-4">
                {/* Intent-to-Skill Routing Matrix */}
                <div className="space-y-2">
                  <div className="text-[13px] font-bold text-slate-900">
                    {locale === 'zh' ? '业务意图与技能分配' : 'Intent-to-Skill Routing'}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={newIntent}
                      onChange={(e) => setNewIntent(e.target.value)}
                      placeholder={locale === 'zh' ? '输入业务意图，如：高净值到期续作提醒' : 'Enter business intent...'}
                      className="dsh-prim-input h-8 flex-1 text-[12px]"
                    />
                    <select
                      value={newRouteSkill}
                      onChange={(e) => setNewRouteSkill(e.target.value)}
                      className="dsh-prim-input h-8 w-52 py-0.5 font-mono text-[12px]"
                    >
                      {ASSEMBLED_SKILLS.map((sk) => (
                        <option key={sk.slug} value={sk.slug}>
                          {sk.slug}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!newIntent.trim() || savingRouting}
                      onClick={() => void handleAddAgentRoute()}
                      className="dsh-prim-btn dsh-prim-btn--primary dsh-prim-btn--sm"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{locale === 'zh' ? '添加规则' : 'Add Rule'}</span>
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                    {agentRouting.routes.map((rt) => (
                      <div key={rt.id} className="flex items-center justify-between gap-2 px-3.5 py-2 text-[12.5px]">
                        <div className="min-w-0">
                          <span className="font-medium text-slate-800">{rt.intent}</span>
                          <span className="mx-2 text-slate-300">→</span>
                          <span className="font-mono font-semibold text-blue-700">{rt.skillSlug}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-[11px] text-slate-500">P{rt.priority} · {rt.fallback}</span>
                          <button
                            type="button"
                            aria-label="Remove route"
                            onClick={() =>
                              void handleSaveAgentRouting({
                                ...agentRouting,
                                routes: agentRouting.routes.filter((item) => item.id !== rt.id),
                              })
                            }
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Circuit-Breaker Config */}
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px] font-bold text-slate-900">
                      {locale === 'zh' ? '超时重试与异常保护' : 'Timeout, Retry & Protection'}
                    </span>
                    <button
                      type="button"
                      disabled={savingRouting}
                      onClick={() => void handleSaveAgentRouting(agentRouting)}
                      className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{locale === 'zh' ? '保存保护策略' : 'Save Policy'}</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11.5px] text-slate-500">
                        {locale === 'zh' ? '最大重试次数' : 'Max Retries'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={5}
                        value={agentRouting.circuitBreaker.maxRetries}
                        onChange={(e) =>
                          setAgentRouting((prev) => ({
                            ...prev,
                            circuitBreaker: { ...prev.circuitBreaker, maxRetries: Number(e.target.value) },
                          }))
                        }
                        className="dsh-prim-input h-8 font-mono text-[12px]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11.5px] text-slate-500">
                        {locale === 'zh' ? '单次超时 (ms)' : 'Timeout (ms)'}
                      </label>
                      <input
                        type="number"
                        min={500}
                        max={30000}
                        step={100}
                        value={agentRouting.circuitBreaker.timeoutMs}
                        onChange={(e) =>
                          setAgentRouting((prev) => ({
                            ...prev,
                            circuitBreaker: { ...prev.circuitBreaker, timeoutMs: Number(e.target.value) },
                          }))
                        }
                        className="dsh-prim-input h-8 font-mono text-[12px]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11.5px] text-slate-500">
                        {locale === 'zh' ? '连续异常暂停阈值' : 'Pause Threshold'}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={agentRouting.circuitBreaker.breakerThreshold}
                        onChange={(e) =>
                          setAgentRouting((prev) => ({
                            ...prev,
                            circuitBreaker: {
                              ...prev.circuitBreaker,
                              breakerThreshold: Number(e.target.value),
                            },
                          }))
                        }
                        className="dsh-prim-input h-8 font-mono text-[12px]"
                      />
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="max-w-xl text-[13px] text-slate-600">
                    {locale === 'zh'
                      ? `统一管理跨项目复用的 ${assetCenter?.totalCanonicalAssets ?? 5} 份公共脚本与标准技能，支持一键同步至全部 ${assetCenter?.totalProjects ?? 3} 个项目。`
                      : `Manage ${assetCenter?.totalCanonicalAssets ?? 5} shared scripts and standard skills, and sync across all ${assetCenter?.totalProjects ?? 3} projects.`}
                  </p>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleSyncAllAssets()}
                    className="dsh-prim-btn dsh-prim-btn--primary"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>{locale === 'zh' ? '一键同步全部项目' : 'Sync All Projects'}</span>
                  </button>
                </div>
                <div className="divide-y divide-slate-200/80 rounded-xl border border-slate-200 bg-white">
                  {(assetCenter?.assets ?? []).map((asset) => (
                    <div
                      key={asset.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[12.5px] font-bold text-slate-900">
                            {asset.name}
                          </span>
                          <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-blue-700">
                            {asset.version}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400">
                            {asset.sha256.slice(0, 8)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[12px] text-slate-600">{asset.summary}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                          {asset.adoptions.map((ad) => (
                            <span
                              key={ad.projectId}
                              className={`font-mono ${
                                ad.status === 'synced'
                                  ? 'text-emerald-700'
                                  : ad.status === 'outdated'
                                    ? 'text-amber-700'
                                    : 'text-slate-400'
                              }`}
                            >
                              {ad.projectSlug}:
                              {ad.status === 'synced'
                                ? '已同步'
                                : ad.status === 'outdated'
                                  ? '需升级'
                                  : '未安装'}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handlePublishAsset(asset.id)}
                          className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
                        >
                          <Upload className="h-3 w-3" />
                          <span>{locale === 'zh' ? '发布新版' : 'New Ver.'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleSyncAllAssets(asset.id)}
                          className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>{locale === 'zh' ? '同步' : 'Sync'}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="px-5 pt-4 pb-2">
            <h2 className="text-[14px] font-bold text-slate-900">{copy.registeredSkillsTitle}</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-y border-slate-200 bg-slate-50/70 text-[11.5px] font-semibold text-slate-500">
                  <th className="px-5 py-2.5 whitespace-nowrap">{locale === 'zh' ? '技能名称' : 'Skill'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">{locale === 'zh' ? '公共脚本' : 'Shared Script'}</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">{locale === 'zh' ? '触发样例' : 'Triggers'}</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">{copy.colStatus}</th>
                  <th className="px-4 py-2.5 text-right whitespace-nowrap">{locale === 'zh' ? '配置' : 'Settings'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ASSEMBLED_SKILLS.map((sk) => {
                  const isDrifted = sk.status === 'drift' && driftCount > 0
                  const savedContract = contractsMap[sk.slug]
                  return (
                    <tr
                      key={sk.slug}
                      onClick={() => setSkillSlug(sk.slug)}
                      className="transition-colors hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="px-5 py-3">
                        <div className="font-semibold text-slate-900">
                          {locale === 'zh' ? sk.nameZh : sk.nameEn}
                        </div>
                        <div className="font-mono text-[11.5px] text-slate-500">
                          {sk.slug} · {sk.version}
                          {savedContract ? ` · ${savedContract.slaBudgetMs}ms` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-3 font-mono text-[12px] text-slate-600 whitespace-nowrap">
                        {sk.sharedScript}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-[12.5px] text-slate-700 tabular-nums whitespace-nowrap">
                        {sk.triggers}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <span
                          className={`inline-block whitespace-nowrap text-[12px] font-semibold ${
                            isDrifted ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {isDrifted
                            ? locale === 'zh'
                              ? '待同步'
                              : 'Outdated'
                            : locale === 'zh'
                              ? '已同步'
                              : 'Synced'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            openContractDrawer(sk)
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11.5px] font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700 cursor-pointer"
                        >
                          <SlidersHorizontal className="h-3 w-3" />
                          <span>{locale === 'zh' ? '配置' : 'Edit'}</span>
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="fde-surface-card flex flex-col lg:col-span-5">
          <div className="flex min-h-[56px] items-center justify-between border-b border-slate-200/80 px-4 py-2">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-slate-600" aria-hidden="true" />
              <h2 className="text-[14px] font-bold text-slate-900">{copy.executionLogTitle}</h2>
            </div>
            {auditOutput ? (
              <span
                className={`text-[11.5px] font-semibold ${
                  auditOutput.ok ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {auditOutput.ok
                  ? locale === 'zh'
                    ? '通过'
                    : 'PASS'
                  : locale === 'zh'
                    ? '告警'
                    : 'WARN'}{' '}
                · {auditOutput.timestamp}
              </span>
            ) : (
              <span className="text-[11.5px] font-medium text-slate-400">
                {locale === 'zh' ? '规范就绪 · v2.1.0' : 'Ready · v2.1.0'}
              </span>
            )}
          </div>

          <div className="flex flex-1 flex-col p-4">
            {auditOutput ? (
              <div className="flex flex-1 flex-col gap-2.5">
                <div className="font-mono text-[12px] font-semibold text-slate-700">
                  {auditOutput.action}
                </div>
                <pre className="min-h-[340px] flex-1 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-[12px] leading-relaxed text-slate-100">
                  {auditOutput.payload}
                </pre>
              </div>
            ) : (
              (() => {
                const focusedSkill =
                  ASSEMBLED_SKILLS.find((s) => s.slug === skillSlug) ?? ASSEMBLED_SKILLS[0]!
                const focusedContract = contractsMap[focusedSkill.slug]
                return (
                  <div className="flex flex-1 flex-col gap-3.5">
                    <div className="space-y-2">
                      <div className="text-[11.5px] font-semibold text-slate-400">
                        {locale === 'zh' ? '上线前核验项' : 'Pre-Check Readiness'}
                      </div>
                      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/50">
                        {[
                          {
                            title: locale === 'zh' ? '技能上线规范 (v2.1.0)' : 'Skill Readiness Standard (v2.1.0)',
                            meta: `${focusedSkill.nameZh} · ${focusedSkill.slug}`,
                            status: locale === 'zh' ? '待核验' : 'Ready',
                            cls: 'text-blue-700',
                          },
                          {
                            title: locale === 'zh' ? '公共脚本版本一致性' : 'Shared Script Consistency',
                            meta:
                              driftCount > 0
                                ? locale === 'zh'
                                  ? `有 ${driftCount} 处脚本待同步`
                                  : `${driftCount} outdated script(s)`
                                : locale === 'zh'
                                  ? '全部 4 个技能脚本版本一致'
                                  : 'All 4 skills synced',
                            status:
                              driftCount > 0
                                ? locale === 'zh'
                                  ? '待同步'
                                  : 'Sync'
                                : locale === 'zh'
                                  ? '正常'
                                  : 'OK',
                            cls: driftCount > 0 ? 'text-amber-700' : 'text-emerald-700',
                          },
                          {
                            title: locale === 'zh' ? '意图分配与超时保护' : 'Intent Routing & Timeout Guard',
                            meta:
                              locale === 'zh'
                                ? `${agentRouting.routes.length} 条分配规则 · 超时 ${agentRouting.circuitBreaker.timeoutMs}ms`
                                : `${agentRouting.routes.length} rules · timeout ${agentRouting.circuitBreaker.timeoutMs}ms`,
                            status: locale === 'zh' ? '正常' : 'OK',
                            cls: 'text-emerald-700',
                          },
                          {
                            title: locale === 'zh' ? '托管外部工具自动发现 (MCP)' : 'Discovered External Tools (MCP)',
                            meta:
                              mcpServers.length > 0
                                ? locale === 'zh'
                                  ? `已发现 ${mcpServers.length} 个只读工具 · ${mcpServers.map((s) => s.id).join(', ')}`
                                  : `${mcpServers.length} ready · ${mcpServers.map((s) => s.id).join(', ')}`
                                : locale === 'zh'
                                  ? '待配置 mcp-servers.json'
                                  : 'No MCP servers discovered',
                            status:
                              mcpServers.length > 0
                                ? locale === 'zh'
                                  ? `${mcpServers.length} 个就绪`
                                  : `${mcpServers.length} Ready`
                                : locale === 'zh'
                                  ? '未发现'
                                  : 'None',
                            cls: mcpServers.length > 0 ? 'text-emerald-700' : 'text-slate-400',
                          },
                        ].map((row) => (
                          <div key={row.title} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-semibold text-slate-800">{row.title}</div>
                              <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500">{row.meta}</div>
                            </div>
                            <span className={`shrink-0 text-[11.5px] font-semibold ${row.cls}`}>
                              {row.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Focused Skill Production Contract Preview */}
                    <div className="flex flex-1 flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11.5px] font-semibold text-slate-400">
                          {locale === 'zh' ? '当前技能配置预览' : 'Selected Skill Config'}
                        </span>
                        <button
                          type="button"
                          onClick={() => openContractDrawer(focusedSkill)}
                          className="text-[11.5px] font-medium text-blue-600 hover:underline cursor-pointer"
                        >
                          {locale === 'zh' ? '修改配置 →' : 'Edit →'}
                        </button>
                      </div>
                      <pre className="flex-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-3.5 font-mono text-[11.5px] leading-relaxed text-slate-200">
{`skill: ${focusedSkill.slug}
version: "${focusedSkill.version}"
shared_lib: "${focusedSkill.sharedScript}"
triggers_count: ${focusedSkill.triggers}
sla_budget_ms: ${focusedContract?.slaBudgetMs ?? 3500}
degrade_strategy: "${focusedContract?.degradeStrategy ?? 'UNKNOWN_FALLBACK'}"
compliance_domain: "${focusedContract?.complianceDomain ?? 'retail_wealth_readonly'}"
mcp_tools: [${(focusedContract?.mcpTools ?? DEFAULT_CONTRACT.mcpTools ?? []).map((t) => `"${t}"`).join(', ')}]
circuit_breaker:
  max_retries: ${agentRouting.circuitBreaker.maxRetries}
  timeout_ms: ${agentRouting.circuitBreaker.timeoutMs}
  threshold: ${agentRouting.circuitBreaker.breakerThreshold}`}
                      </pre>
                    </div>
                  </div>
                )
              })()
            )}
          </div>
        </section>
      </div>

      {/* Slide-Over Drawer: Skill Production Contract Form */}
      <StudioDrawer
        open={contractSkill !== null}
        title={
          contractSkill
            ? `${locale === 'zh' ? '技能运行配置' : 'Skill Settings'} · ${contractSkill.nameZh}`
            : ''
        }
        subtitle={
          contractSkill
            ? locale === 'zh'
              ? `${contractSkill.slug} (${contractSkill.version}) · 保存后同步至项目配置`
              : `${contractSkill.nameEn} (${contractSkill.version})`
            : undefined
        }
        closeLabel={copy.close}
        onClose={() => setContractSkill(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setContractSkill(null)}
              className="dsh-prim-btn dsh-prim-btn--outline"
            >
              {copy.cancel}
            </button>
            <button
              type="button"
              disabled={savingContract}
              onClick={() => void handleSaveSkillContract()}
              className="dsh-prim-btn dsh-prim-btn--primary"
            >
              {savingContract ? copy.saving : locale === 'zh' ? '保存配置' : 'Save Settings'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="fde-sk-onto" className="mb-1 block text-[12.5px] font-medium text-slate-700">
              {locale === 'zh' ? '依赖数据视图' : 'Data Dependencies'}
            </label>
            <input
              id="fde-sk-onto"
              type="text"
              value={contractForm.ontoDeps}
              onChange={(e) => setContractForm((f) => ({ ...f, ontoDeps: e.target.value }))}
              className="dsh-prim-input font-mono text-[12px]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="fde-sk-sla" className="mb-1 block text-[12.5px] font-medium text-slate-700">
                {locale === 'zh' ? '响应时限 (ms)' : 'Response Limit (ms)'}
              </label>
              <input
                id="fde-sk-sla"
                type="number"
                min={100}
                max={30000}
                step={50}
                value={contractForm.slaBudgetMs}
                onChange={(e) =>
                  setContractForm((f) => ({ ...f, slaBudgetMs: Number(e.target.value) }))
                }
                className="dsh-prim-input font-mono text-[12px]"
              />
            </div>
            <div>
              <label htmlFor="fde-sk-degrade" className="mb-1 block text-[12.5px] font-medium text-slate-700">
                {locale === 'zh' ? '异常兜底方式' : 'Fallback Mode'}
              </label>
              <select
                id="fde-sk-degrade"
                value={contractForm.degradeStrategy}
                onChange={(e) =>
                  setContractForm((f) => ({
                    ...f,
                    degradeStrategy: e.target.value as SkillContractConfig['degradeStrategy'],
                  }))
                }
                className="dsh-prim-input text-[12px]"
              >
                <option value="UNKNOWN_FALLBACK">缺值兜底并提醒</option>
                <option value="HUMAN_HANDOFF">转人工坐席复核</option>
                <option value="READONLY_CACHE">使用只读缓存快照</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="fde-sk-domain" className="mb-1 block text-[12.5px] font-medium text-slate-700">
              {locale === 'zh' ? '只读保护范围' : 'Read-Only Protection Scope'}
            </label>
            <input
              id="fde-sk-domain"
              type="text"
              value={contractForm.complianceDomain}
              onChange={(e) => setContractForm((f) => ({ ...f, complianceDomain: e.target.value }))}
              className="dsh-prim-input font-mono text-[12px]"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-slate-700">
                <Plug className="h-3.5 w-3.5 text-blue-600" />
                <span>{locale === 'zh' ? '绑定托管外部工具（自动发现）' : 'Bind Discovered External Tools (MCP)'}</span>
              </span>
              <span className="font-mono text-[11px] text-slate-400">
                {mcpServers.length} {locale === 'zh' ? '个可用' : 'available'}
              </span>
            </div>
            <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
              {mcpServers.length === 0 ? (
                <div className="px-2 py-2 text-[12px] text-slate-500">
                  {locale === 'zh' ? '当前工作区未发现托管外部工具。' : 'No external MCP tools discovered.'}
                </div>
              ) : (
                mcpServers.map((srv) => {
                  const selectedTools = contractForm.mcpTools ?? DEFAULT_CONTRACT.mcpTools ?? []
                  const checked = selectedTools.includes(srv.id)
                  return (
                    <label
                      key={srv.id}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[12px] transition-colors cursor-pointer ${
                        checked
                          ? 'border-blue-300 bg-blue-50/60 text-blue-950'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-blue-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = checked
                              ? selectedTools.filter((id) => id !== srv.id)
                              : [...selectedTools, srv.id]
                            setContractForm((f) => ({ ...f, mcpTools: next }))
                          }}
                          className="h-3.5 w-3.5 accent-blue-600 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{srv.name}</div>
                          <div className="truncate font-mono text-[10.5px] text-slate-500">
                            {srv.id} · {srv.transport}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[10.5px] font-semibold text-emerald-700">
                        {srv.readonly ? (locale === 'zh' ? '只读' : 'RO') : 'MCP'}
                      </span>
                    </label>
                  )
                })
              )}
            </div>
          </div>
        </div>
      </StudioDrawer>

      <AutoFixModal
        open={autoFixOpen}
        locale={locale}
        projectId={activeProject?.id ?? null}
        projectName={activeProject?.name}
        branch={activeProject?.active_branch}
        gateLevel="L2"
        stageLabelZh="技能与智能体装配"
        stageLabelEn="Skill & Agent Assembly"
        defaultIssue={`当前技能 ${skillSlug || 'followup-plan-builder'} 存在 ${driftCount} 处公共脚本版本漂移，请检查 _shared 公共依赖、入参规范与已绑定的只读外部工具 (${mcpServers.map((s) => s.id).join(', ') || 'ecif-customer-readonly'}) 并自动收敛。`}
        onClose={() => setAutoFixOpen(false)}
        onNotify={onNotify}
      />
    </div>
  )
}
