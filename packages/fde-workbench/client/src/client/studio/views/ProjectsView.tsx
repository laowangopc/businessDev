import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  Activity,
  Check,
  Cpu,
  FolderKanban,
  GitBranch,
  GitMerge,
  History,
  KeyRound,
  Library,
  Pencil,
  Plus,
  RefreshCw,
  Route,
  ShieldCheck,
  ShieldX,
  SlidersHorizontal,
  Trash2,
  Zap,
} from 'lucide-react'
import type {
  ActivityFeedItem,
  LlmProfileRecord,
  LlmRouteDecisionPayload,
  ProjectRecord,
} from '../../studio-api/fde.ts'
import {
  applyProjectBankTemplate,
  fetchActivityFeed,
  fetchBankTemplates,
  gatedMergeProjectBranch,
  inspectProjectBranchGates,
  listProjectSnapshots,
  rollbackProjectSnapshot,
  type BankDomainTemplateItem,
  type BranchGateCheckPayload,
  type GitSnapshotItem,
} from '../../studio-api/studio-bridge.ts'
import { HostCompatModal } from '../HostCompatModal.tsx'
import { StudioDrawer } from '../StudioDrawer.tsx'
import { StudioModal, type StudioLocaleCode } from '../StudioModal.tsx'
import type { FdeCopy } from '../i18n.ts'
import type { FdePermission, FdeUserRole } from '../rbac-client.ts'
import { getProjectMeta, validateNewProjectInput } from '../studio-data.ts'

export interface ProjectsViewProps {
  locale: StudioLocaleCode
  copy: FdeCopy
  activeRole: FdeUserRole
  loading?: boolean
  projects: readonly ProjectRecord[]
  activeProject: ProjectRecord | null
  profiles: readonly LlmProfileRecord[]
  probing: boolean
  probePct: number
  probeStep: 0 | 1 | 2 | 3 | 4
  guardPermission: (perm: FdePermission) => boolean
  onSelectProject: (project: ProjectRecord) => void
  onToggleBranch: (projectId: string) => Promise<void> | void
  onCreateProject: (slug: string, name: string) => Promise<{ ok: boolean; error?: string }>
  onUpdateProject: (
    projectId: string,
    patch: {
      name?: string
      status?: ProjectRecord['status']
      riskLevel?: ProjectRecord['risk_level']
      remarks?: string
      workbenchEvalProjectId?: string | null
    },
  ) => Promise<{ ok: boolean; error?: string }>
  onDeleteProject: (projectId: string) => Promise<{ ok: boolean; error?: string }>
  onCreateLlmProfile: (input: {
    name: string
    role: 'reasoning' | 'fast_tool' | 'embedding'
    provider: 'openai_compat' | 'vllm' | 'ollama' | 'deepseek' | 'qwen'
    baseUrl: string
    modelName: string
    apiKey: string
  }) => Promise<{ ok: boolean; error?: string }>
  onUpdateLlmProfile: (
    profileId: string,
    patch: {
      name?: string
      role?: 'reasoning' | 'fast_tool' | 'embedding'
      provider?: 'openai_compat' | 'vllm' | 'ollama' | 'deepseek' | 'qwen'
      baseUrl?: string
      modelName?: string
      apiKey?: string
    },
  ) => Promise<{ ok: boolean; error?: string }>
  onDeleteLlmProfile: (profileId: string) => Promise<{ ok: boolean; error?: string }>
  onTestRoute: (
    task: 'tool_execution' | 'interview_spec' | 'ontology_draft' | 'tacit_rule_extraction',
  ) => Promise<{ ok: boolean; decision: LlmRouteDecisionPayload | null; message: string }>
  onRunProbe: () => void
  onNotify?: (msg: string, tone?: 'success' | 'info' | 'warning') => void
  onRefresh?: () => void
}

const STATUS_LABELS: Record<
  NonNullable<ProjectRecord['status']>,
  { zh: string; en: string; cls: string }
> = {
  draft: { zh: '草稿', en: 'Draft', cls: 'text-slate-600' },
  building: { zh: '建设中', en: 'Building', cls: 'text-blue-700' },
  staging: { zh: '预发联调', en: 'Staging', cls: 'text-amber-700' },
  released: { zh: '已发布', en: 'Released', cls: 'text-emerald-700' },
  archived: { zh: '已归档', en: 'Archived', cls: 'text-slate-400' },
}

const RISK_LABELS: Record<
  NonNullable<ProjectRecord['risk_level']>,
  { zh: string; en: string; cls: string }
> = {
  low: { zh: '低风险', en: 'Low', cls: 'text-emerald-700' },
  medium: { zh: '中风险', en: 'Medium', cls: 'text-blue-700' },
  high: { zh: '高风险', en: 'High', cls: 'text-amber-700' },
  critical: { zh: '极高风险', en: 'Critical', cls: 'text-rose-700' },
}

const PROBE_STEPS = [
  { step: 1, zh: '1.网络连通', en: '1.Connect' },
  { step: 2, zh: '2.能力确认', en: '2.Tools' },
  { step: 3, zh: '3.长度校验', en: '3.Length' },
  { step: 4, zh: '4.检测结论', en: '4.Verdict' },
] as const

export function ProjectsView({
  locale,
  copy,
  loading = false,
  projects,
  activeProject,
  profiles,
  probing,
  probePct,
  probeStep,
  guardPermission,
  onSelectProject,
  onToggleBranch,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onCreateLlmProfile,
  onUpdateLlmProfile,
  onDeleteLlmProfile,
  onTestRoute,
  onRunProbe,
  onNotify,
  onRefresh,
}: ProjectsViewProps): ReactNode {
  const [createOpen, setCreateOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [newSlug, setNewSlug] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Project Detail Drawer state
  const [detailProject, setDetailProject] = useState<ProjectRecord | null>(null)
  const [editProjName, setEditProjName] = useState('')
  const [editProjStatus, setEditProjStatus] = useState<NonNullable<ProjectRecord['status']>>('building')
  const [editProjRisk, setEditProjRisk] = useState<NonNullable<ProjectRecord['risk_level']>>('medium')
  const [editEvalProjectId, setEditEvalProjectId] = useState('')
  const [editProjRemarks, setEditProjRemarks] = useState('')
  const [savingDetail, setSavingDetail] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  // Add / Edit Intranet LLM Profile Modal state
  const [llmModalOpen, setLlmModalOpen] = useState(false)
  const [editingLlmId, setEditingLlmId] = useState<string | null>(null)
  const [llmName, setLlmName] = useState('')
  const [llmRole, setLlmRole] = useState<'fast_tool' | 'reasoning' | 'embedding'>('fast_tool')
  const [llmProvider, setLlmProvider] = useState<'vllm' | 'ollama' | 'deepseek' | 'qwen' | 'openai_compat'>('vllm')
  const [llmBaseUrl, setLlmBaseUrl] = useState('http://127.0.0.1:3000/api/fde-mock-llm/v1')
  const [llmModelName, setLlmModelName] = useState('deepseek-chat')
  const [llmApiKey, setLlmApiKey] = useState('')
  const [llmFormError, setLlmFormError] = useState<string | null>(null)
  const [llmSubmitting, setLlmSubmitting] = useState(false)

  const [routeTask, setRouteTask] = useState<'tool_execution' | 'interview_spec' | 'tacit_rule_extraction'>('tool_execution')
  const [routingBusy, setRoutingBusy] = useState(false)
  const [routeResult, setRouteResult] = useState<{
    ok: boolean
    text: string
    model?: string
    slot?: string
  } | null>(null)

  // Activity Log Feed state
  const [activityItems, setActivityItems] = useState<ActivityFeedItem[]>([])
  const [loadingActivity, setLoadingActivity] = useState(true)

  // Phase 2 Branch Gated Merge & Snapshot Rollback state
  const [branchModalOpen, setBranchModalOpen] = useState(false)
  const [branchGate, setBranchGate] = useState<BranchGateCheckPayload | null>(null)
  const [snapshots, setSnapshots] = useState<GitSnapshotItem[]>([])
  const [branchBusy, setBranchBusy] = useState(false)
  const [branchFeedback, setBranchFeedback] = useState<{ ok: boolean; text: string } | null>(null)

  // Phase 3 Bank Domain Template Library (35 production Skills) state
  const [templateModalOpen, setTemplateModalOpen] = useState(false)
  const [bankTemplates, setBankTemplates] = useState<BankDomainTemplateItem[]>([])
  const [totalBankSkills, setTotalBankSkills] = useState(35)
  const [selectedTplId, setSelectedTplId] = useState<BankDomainTemplateItem['id']>('retail_crm')
  const [selectedSkillSlugs, setSelectedSkillSlugs] = useState<string[]>([])
  const [applyingTpl, setApplyingTpl] = useState(false)
  const [hostCompatOpen, setHostCompatOpen] = useState(false)

  const refreshActivity = useCallback(async () => {
    setLoadingActivity(true)
    const res = await fetchActivityFeed()
    setLoadingActivity(false)
    if (res.ok && res.data) {
      setActivityItems(res.data.items)
    }
  }, [])

  useEffect(() => {
    void refreshActivity()
  }, [refreshActivity, projects.length])

  const openProjectDetail = (proj: ProjectRecord) => {
    setDetailProject(proj)
    setEditProjName(proj.name)
    setEditProjStatus(proj.status ?? 'building')
    setEditProjRisk(proj.risk_level ?? 'medium')
    setEditEvalProjectId(proj.workbench_eval_project_id ?? '')
    setEditProjRemarks(proj.remarks ?? '')
    setConfirmDeleteId(null)
  }

  const handleSaveProjectDetail = async () => {
    if (!detailProject || !editProjName.trim()) return
    setSavingDetail(true)
    const res = await onUpdateProject(detailProject.id, {
      name: editProjName.trim(),
      status: editProjStatus,
      riskLevel: editProjRisk,
      workbenchEvalProjectId: editEvalProjectId.trim() || null,
      remarks: editProjRemarks.trim(),
    })
    setSavingDetail(false)
    if (res.ok) {
      setDetailProject(null)
    }
  }

  const handleConfirmDeleteProject = async (projId: string) => {
    if (confirmDeleteId !== projId) {
      setConfirmDeleteId(projId)
      return
    }
    setSavingDetail(true)
    const res = await onDeleteProject(projId)
    setSavingDetail(false)
    if (res.ok) {
      setDetailProject(null)
      setConfirmDeleteId(null)
    }
  }

  const openAddLlmModal = () => {
    if (!guardPermission('llm:manage')) return
    setEditingLlmId(null)
    setLlmName('')
    setLlmRole('fast_tool')
    setLlmProvider('vllm')
    setLlmBaseUrl('http://127.0.0.1:3000/api/fde-mock-llm/v1')
    setLlmModelName('deepseek-chat')
    setLlmApiKey('')
    setLlmFormError(null)
    setLlmModalOpen(true)
  }

  const openEditLlmModal = (prof: LlmProfileRecord) => {
    if (!guardPermission('llm:manage')) return
    setEditingLlmId(prof.id)
    setLlmName(prof.name)
    setLlmRole(prof.role)
    setLlmProvider(
      (prof.provider as 'vllm' | 'ollama' | 'deepseek' | 'qwen' | 'openai_compat') ?? 'vllm',
    )
    setLlmBaseUrl(prof.base_url)
    setLlmModelName(prof.model_name)
    setLlmApiKey('')
    setLlmFormError(null)
    setLlmModalOpen(true)
  }

  const openBranchGateModal = async () => {
    if (!activeProject) return
    setBranchModalOpen(true)
    setBranchFeedback(null)
    setBranchBusy(true)
    const [gateRes, snapRes] = await Promise.all([
      inspectProjectBranchGates(activeProject.id, activeProject.active_branch),
      listProjectSnapshots(activeProject.id),
    ])
    setBranchBusy(false)
    if (gateRes.ok && gateRes.data) setBranchGate(gateRes.data)
    if (snapRes.ok && snapRes.data) setSnapshots(snapRes.data.snapshots)
  }

  const handleExecuteGatedMerge = async () => {
    if (!activeProject) return
    if (!guardPermission('branch:merge')) return
    setBranchBusy(true)
    const res = await gatedMergeProjectBranch(
      activeProject.id,
      activeProject.active_branch,
      'main',
    )
    setBranchBusy(false)
    setBranchFeedback({ ok: res.ok, text: res.message })
    onNotify?.(res.message, res.ok ? 'success' : 'warning')
    if (res.ok) {
      onRefresh?.()
      void refreshActivity()
      const snapRes = await listProjectSnapshots(activeProject.id)
      if (snapRes.ok && snapRes.data) setSnapshots(snapRes.data.snapshots)
    }
  }

  const handleRollbackSnapshot = async (sha: string) => {
    if (!activeProject) return
    if (!guardPermission('branch:merge')) return
    setBranchBusy(true)
    const res = await rollbackProjectSnapshot(activeProject.id, sha, activeProject.active_branch)
    setBranchBusy(false)
    setBranchFeedback({ ok: res.ok, text: res.message })
    onNotify?.(res.message, res.ok ? 'success' : 'warning')
    if (res.ok) {
      const snapRes = await listProjectSnapshots(activeProject.id)
      if (snapRes.ok && snapRes.data) setSnapshots(snapRes.data.snapshots)
    }
  }

  const openTemplateLibraryModal = async () => {
    setTemplateModalOpen(true)
    if (bankTemplates.length > 0) return
    const res = await fetchBankTemplates()
    if (res.ok && res.data) {
      setBankTemplates(res.data.templates)
      setTotalBankSkills(res.data.totalSkills)
      const first = res.data.templates[0]
      if (first) {
        setSelectedTplId(first.id)
        setSelectedSkillSlugs(first.starterSkills.map((s) => s.slug))
      }
    }
  }

  const handleSelectDomainTemplate = (tpl: BankDomainTemplateItem) => {
    setSelectedTplId(tpl.id)
    setSelectedSkillSlugs(tpl.starterSkills.map((s) => s.slug))
  }

  const toggleSkillSlug = (slug: string) => {
    setSelectedSkillSlugs((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug],
    )
  }

  const handleApplySelectedTemplate = async () => {
    if (!activeProject || selectedSkillSlugs.length === 0) return
    if (!guardPermission('skills:edit')) return
    setApplyingTpl(true)
    const res = await applyProjectBankTemplate(
      activeProject.id,
      selectedTplId,
      selectedSkillSlugs,
    )
    setApplyingTpl(false)
    onNotify?.(res.message, res.ok ? 'success' : 'warning')
    if (res.ok) {
      setTemplateModalOpen(false)
      void refreshActivity()
    }
  }

  const activeTemplate =
    bankTemplates.find((t) => t.id === selectedTplId) ?? bankTemplates[0] ?? null

  const onlineProfiles = profiles.filter((p) => p.capabilities?.reachable !== false).length
  const totalProfiles = Math.max(profiles.length, 2)

  const handleCreateSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const validationErr = validateNewProjectInput(
      newSlug,
      newName,
      projects.map((p) => p.slug),
      locale,
    )
    if (validationErr) {
      setFormError(validationErr)
      return
    }
    setFormError(null)
    setSubmitting(true)
    const result = await onCreateProject(newSlug.trim(), newName.trim())
    setSubmitting(false)
    if (!result.ok) {
      setFormError(result.error ?? (locale === 'zh' ? '创建失败' : 'Creation failed'))
      return
    }
    setNewName('')
    setNewSlug('')
    setCreateOpen(false)
  }

  const handleLlmSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (
      !llmName.trim() ||
      !llmBaseUrl.trim() ||
      !llmModelName.trim() ||
      (!editingLlmId && !llmApiKey.trim())
    ) {
      setLlmFormError(
        locale === 'zh'
          ? '请完整填写算力名称、内网地址、模型名与密钥'
          : 'All required fields must be filled',
      )
      return
    }
    setLlmFormError(null)
    setLlmSubmitting(true)
    const res = editingLlmId
      ? await onUpdateLlmProfile(editingLlmId, {
          name: llmName.trim(),
          role: llmRole,
          provider: llmProvider,
          baseUrl: llmBaseUrl.trim(),
          modelName: llmModelName.trim(),
          ...(llmApiKey.trim() ? { apiKey: llmApiKey.trim() } : {}),
        })
      : await onCreateLlmProfile({
          name: llmName.trim(),
          role: llmRole,
          provider: llmProvider,
          baseUrl: llmBaseUrl.trim(),
          modelName: llmModelName.trim(),
          apiKey: llmApiKey.trim(),
        })
    setLlmSubmitting(false)
    if (!res.ok) {
      setLlmFormError(res.error ?? (locale === 'zh' ? '算力保存失败' : 'Failed to save LLM profile'))
      return
    }
    setEditingLlmId(null)
    setLlmName('')
    setLlmApiKey('')
    setLlmModalOpen(false)
  }

  const handleRunRouteTest = async () => {
    setRoutingBusy(true)
    const res = await onTestRoute(routeTask)
    setRoutingBusy(false)
    setRouteResult({
      ok: res.ok,
      text: res.decision?.reason ?? res.message,
      model: res.decision?.profile.model_name,
      slot: res.decision?.slot,
    })
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      {/* Top 4-Column Responsive KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="fde-kpi-card fde-stagger-1 px-4 py-3">
          <div className="flex items-center justify-between text-[12.5px] font-medium text-slate-500">
            <span>{copy.kpiActiveProjects}</span>
            <span className="fde-kpi-icon fde-kpi-icon--blue" aria-hidden="true">
              <FolderKanban className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[24px] font-bold leading-none tracking-tight text-slate-900 tabular-nums">
              {projects.length}
            </span>
            <span className="truncate text-[11.5px] text-slate-500">
              {locale === 'zh' ? '行内本地安全存储' : 'Saved locally in intranet'}
            </span>
          </div>
        </div>

        <div className="fde-kpi-card fde-stagger-2 px-4 py-3">
          <div className="flex items-center justify-between text-[12.5px] font-medium text-slate-500">
            <span>{copy.kpiIntranetLlm}</span>
            <span className="fde-kpi-icon fde-kpi-icon--blue" aria-hidden="true">
              <Cpu className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[24px] font-bold leading-none tracking-tight text-slate-900 tabular-nums">
              {onlineProfiles}
              <span className="mx-0.5 text-[15px] font-medium text-slate-400">/</span>
              {totalProfiles}
            </span>
            <span className="truncate text-[11.5px] text-slate-500">
              {locale === 'zh' ? '推理 / 工具 / 检索就绪' : 'Reasoning / tool / search ready'}
            </span>
          </div>
        </div>

        <div className="fde-kpi-card fde-stagger-3 px-4 py-3">
          <div className="flex items-center justify-between text-[12.5px] font-medium text-slate-500">
            <span>{copy.kpiGatePassRate}</span>
            <span className="fde-kpi-icon fde-kpi-icon--emerald" aria-hidden="true">
              <ShieldCheck className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[24px] font-bold leading-none tracking-tight text-slate-900 tabular-nums">
              96<span className="ml-0.5 text-[14px] font-semibold text-slate-500">%</span>
            </span>
            <span className="truncate text-[11.5px] text-slate-500">
              {locale === 'zh' ? '5 级上线自动质检' : '5-stage automated checks'}
            </span>
          </div>
        </div>

        <div className="fde-kpi-card fde-stagger-4 px-4 py-3">
          <div className="flex items-center justify-between text-[12.5px] font-medium text-slate-500">
            <span>{copy.kpiRedlineGuard}</span>
            <span className="fde-kpi-icon fde-kpi-icon--slate" aria-hidden="true">
              <ShieldX className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[24px] font-bold leading-none tracking-tight text-slate-900 tabular-nums">
              100<span className="ml-0.5 text-[14px] font-semibold text-slate-500">%</span>
            </span>
            <span className="truncate text-[11.5px] text-slate-500">
              {locale === 'zh' ? '核心只读区严防误改' : 'Read-only zone enforced'}
            </span>
          </div>
        </div>
      </div>

      {/* Main 12-Col Balanced Split: Left (Workbench + Audit Feed) vs Right (Intranet LLM Probe) */}
      <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
        {/* Left 8 Cols: Project Workbench Table + Recent Audit Feed stacked cleanly */}
        <div className="flex flex-col gap-4 lg:col-span-8">
        <section className="fde-surface-card flex flex-col">
          <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2">
            <h2 className="text-[14.5px] font-bold text-slate-900">{copy.projectWorkbench}</h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={!activeProject}
                onClick={() => void openTemplateLibraryModal()}
                className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
              >
                <Library className="h-3.5 w-3.5 text-blue-600" />
                <span>
                  {locale === 'zh' ? `银行模板库 (${totalBankSkills})` : `Bank Templates (${totalBankSkills})`}
                </span>
              </button>
              <button
                type="button"
                disabled={!activeProject}
                onClick={() => void openBranchGateModal()}
                className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
              >
                <GitMerge className="h-3.5 w-3.5 text-emerald-600" />
                <span>{locale === 'zh' ? '版本合并与回退' : 'Merge & Rollback'}</span>
              </button>
              <button
                type="button"
                onClick={() => setHostCompatOpen(true)}
                className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-slate-600" />
                <span>{locale === 'zh' ? '运行环境自检' : 'Environment Check'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!guardPermission('project:write')) return
                  setFormError(null)
                  setCreateOpen(true)
                }}
                className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{copy.newProject}</span>
              </button>
            </div>
          </div>
          <div className="border-b border-slate-100 bg-slate-50/45 px-4 py-1.5 text-[11.5px] text-slate-500">
            {locale === 'zh'
              ? '点击任意项目即可切换当前工作空间；点击「详情」可在右侧调整项目状态、风险等级与关联评测任务。'
              : 'Select any project row to switch workspace, or open Details to manage status, risk level, and evaluation link.'}
          </div>

          <div className="overflow-x-auto">
            {loading ? (
              <div className="space-y-3 p-5" aria-busy="true">
                <div className="fde-skeleton h-12 w-full" />
                <div className="fde-skeleton h-12 w-full" />
                <div className="fde-skeleton h-12 w-full" />
              </div>
            ) : projects.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <FolderKanban className="mx-auto mb-3 h-7 w-7 text-slate-400" />
                <div className="text-[14px] font-semibold text-slate-800">
                  {locale === 'zh' ? '暂无已注册交付项目' : 'No delivery projects yet'}
                </div>
                <p className="mt-1 text-[12.5px] text-slate-500">
                  {locale === 'zh'
                    ? '点击「新建项目」初始化标准目录与 Git 仓库，或导入银行行业资产模板。'
                    : 'Create your first project to initialize the standard workspace and Git repo.'}
                </p>
              </div>
            ) : (
              <table className="w-full min-w-[660px] border-collapse text-left text-[13.5px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[12px] font-semibold text-slate-500">
                    <th className="px-5 py-3">{copy.colProject}</th>
                    <th className="px-3 py-3">{locale === 'zh' ? '状态 / 风险' : 'Status / Risk'}</th>
                    <th className="px-3 py-3">{copy.colBranch}</th>
                    <th className="px-3 py-3 text-right">{copy.colStage}</th>
                    <th className="px-4 py-3 text-right">{locale === 'zh' ? '配置' : 'Detail'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {projects.map((proj) => {
                    const meta = getProjectMeta(proj.slug)
                    const isActive = activeProject?.id === proj.id
                    const statusInfo = STATUS_LABELS[proj.status ?? 'building']
                    const riskInfo = RISK_LABELS[proj.risk_level ?? 'medium']
                    return (
                      <tr
                        key={proj.id}
                        onClick={() => onSelectProject(proj)}
                        className={`transition-colors cursor-pointer ${
                          isActive ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] ${
                                isActive
                                  ? 'border-blue-600 bg-blue-600 text-white'
                                  : 'border-slate-300 bg-white text-transparent'
                              }`}
                              aria-hidden="true"
                            >
                              <Check className="h-3 w-3" />
                            </span>
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900">{proj.name}</div>
                              <div className="mt-0.5 text-[12px] text-slate-500">
                                <span className="font-mono text-slate-400">{proj.slug}</span>
                                <span aria-hidden="true"> · </span>
                                <span>{locale === 'zh' ? meta.domainZh : meta.domainEn}</span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 whitespace-nowrap text-[12.5px]">
                          <div className={`font-semibold ${statusInfo.cls}`}>
                            {locale === 'zh' ? statusInfo.zh : statusInfo.en}
                          </div>
                          <div className={`text-[11.5px] ${riskInfo.cls}`}>
                            {locale === 'zh' ? riskInfo.zh : riskInfo.en}
                          </div>
                        </td>
                        <td className="px-3 py-3.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              void onToggleBranch(proj.id)
                            }}
                            aria-label={`${proj.name} ${copy.colBranch}: ${proj.active_branch}`}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-[12px] font-medium text-slate-700 transition-colors hover:border-blue-300 hover:text-blue-700 cursor-pointer"
                          >
                            <GitBranch className="h-3.5 w-3.5 text-slate-400" />
                            <span>{proj.active_branch}</span>
                          </button>
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-[12.5px] font-medium text-slate-700 tabular-nums whitespace-nowrap">
                          L0–L{meta.gateLevelReached}
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              openProjectDetail(proj)
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[12px] font-medium text-slate-700 transition-colors hover:border-blue-300 hover:text-blue-700 cursor-pointer"
                          >
                            <SlidersHorizontal className="h-3 w-3" />
                            <span>{locale === 'zh' ? '详情' : 'Detail'}</span>
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>

        {/* Recent Gate / Release / Audit Activity Log Feed tucked cleanly under Project Workbench */}
        <section className="fde-surface-card flex flex-1 flex-col">
          <div className="flex min-h-[48px] flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-blue-600" aria-hidden="true" />
              <h2 className="text-[14px] font-bold text-slate-900">
                {locale === 'zh' ? '近期质检、发布与操作记录' : 'Recent Quality Checks & Activity'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void refreshActivity()}
              className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingActivity ? 'animate-spin' : ''}`} />
              <span>{locale === 'zh' ? '刷新记录' : 'Refresh'}</span>
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {loadingActivity ? (
              <div className="space-y-2 p-4">
                <div className="fde-skeleton h-7 w-full" />
                <div className="fde-skeleton h-7 w-full" />
              </div>
            ) : activityItems.length === 0 ? (
              <div className="px-4 py-6 text-center text-[12.5px] text-slate-500">
                {locale === 'zh'
                  ? '暂无质检与发布记录，运行模型检测、规则核验或发布同步后将自动归档于此。'
                  : 'No check or release activity recorded yet.'}
              </div>
            ) : (
              activityItems.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-[12px]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-[11px] font-bold text-blue-700">
                      {item.gateLevel ?? item.level}
                    </span>
                    <span className="font-semibold text-slate-800">{item.projectName}</span>
                    <span className="truncate font-mono text-[11px] text-slate-500">
                      {item.branch} · {item.toolName ?? '自动质检'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 font-mono text-[11px] tabular-nums shrink-0">
                    <span className={item.passed ? 'font-semibold text-emerald-700' : 'font-semibold text-rose-700'}>
                      {item.passed
                        ? locale === 'zh'
                          ? '通过'
                          : 'PASS'
                        : locale === 'zh'
                          ? '未通过'
                          : 'FAIL'}
                    </span>
                    <span className="text-slate-400">
                      {(() => {
                        const d = new Date(item.createdAt)
                        if (Number.isNaN(d.getTime())) return item.createdAt
                        const pad = (n: number) => String(n).padStart(2, '0')
                        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
                      })()}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
        </div>

        {/* Right 4 Cols: Intranet LLM Profiles & 4-Step 3-Second Protocol Probe */}
        <section className="fde-surface-card flex flex-col lg:col-span-4">
          <div className="flex min-h-[56px] items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2">
            <h2 className="truncate text-[14.5px] font-bold text-slate-900">{copy.llmSectionTitle}</h2>
            <button
              type="button"
              onClick={openAddLlmModal}
              className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{locale === 'zh' ? '添加模型' : 'Add Model'}</span>
            </button>
          </div>
          <div className="border-b border-slate-100 bg-slate-50/45 px-4 py-1.5 text-[11.5px] text-slate-500">
            {copy.airGapNote} · {locale === 'zh' ? '按任务自动分配推理与工具模型' : 'Auto-assigns reasoning & tool models'}
          </div>

          <div className="flex-1 divide-y divide-slate-100 px-4">
            {loading ? (
              <div className="space-y-3 py-4">
                <div className="fde-skeleton h-14 w-full" />
                <div className="fde-skeleton h-14 w-full" />
              </div>
            ) : profiles.length === 0 ? (
              <div className="py-8 text-center text-[13px] text-slate-500">
                {locale === 'zh' ? '暂无行内模型配置，请点击「添加模型」接入。' : 'No models configured yet.'}
              </div>
            ) : (
              profiles.map((prof) => {
                const isReasoning = prof.role === 'reasoning'
                const isEmbedding = prof.role === 'embedding'
                const ttft = prof.capabilities?.ttftMs ?? (isReasoning ? 260 : 180)
                const supportsTools = prof.capabilities?.supportsTools ?? (!isReasoning && !isEmbedding)
                return (
                  <div key={prof.id} className="py-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div
                          title={prof.name}
                          className="truncate text-[13.5px] font-semibold text-slate-900"
                        >
                          {prof.name}
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[11.5px] text-slate-500">
                          {prof.model_name} · {prof.role}
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[10.5px] text-slate-400">
                          {prof.base_url}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono text-[12.5px] font-semibold text-slate-800 tabular-nums">
                          {ttft}ms
                        </span>
                        <button
                          type="button"
                          aria-label={locale === 'zh' ? `编辑 ${prof.name}` : `Edit ${prof.name}`}
                          onClick={() => openEditLlmModal(prof)}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-blue-700 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={locale === 'zh' ? `删除 ${prof.name}` : `Delete ${prof.name}`}
                          onClick={() => void onDeleteLlmProfile(prof.id)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-slate-600">
                      <span
                        className={
                          isEmbedding
                            ? 'font-medium text-blue-700'
                            : supportsTools
                              ? 'font-medium text-emerald-700'
                              : 'font-medium text-amber-700'
                        }
                      >
                        {isEmbedding
                          ? locale === 'zh'
                            ? '知识向量检索'
                            : 'Semantic Search'
                          : supportsTools
                            ? copy.toolsReady
                            : copy.routedAuto}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-mono text-slate-500">
                        {locale === 'zh' ? '支持 ' : 'ctx '}
                        {((prof.capabilities?.maxContext ?? 65536) / 1024).toFixed(0)}k
                        {locale === 'zh' ? ' 字长' : ''}
                      </span>
                      {prof.masked_api_key ? (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-400">
                            <KeyRound className="h-3 w-3" />
                            {prof.masked_api_key}
                          </span>
                        </>
                      ) : null}
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {/* Dual-Model Assignment Verification */}
          <div className="space-y-2.5 border-t border-slate-100 bg-slate-50/50 px-4 py-3.5">
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5">
                <div className="text-slate-400">{locale === 'zh' ? '深度推理模型' : 'Reasoning Model'}</div>
                <div className="mt-0.5 truncate font-mono font-semibold text-slate-800">
                  {profiles.find((p) => p.role === 'reasoning')?.model_name ?? 'DeepSeek-R1'}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5">
                <div className="text-slate-400">{locale === 'zh' ? '工具执行模型' : 'Tool Model'}</div>
                <div className="mt-0.5 truncate font-mono font-semibold text-slate-800">
                  {profiles.find((p) => p.role === 'fast_tool')?.model_name ?? 'Qwen2.5-72B'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label={locale === 'zh' ? '测试分配的业务场景' : 'Test scenario'}
                value={routeTask}
                onChange={(e) =>
                  setRouteTask(e.target.value as 'tool_execution' | 'interview_spec' | 'tacit_rule_extraction')
                }
                className="dsh-prim-input h-8 flex-1 py-1 text-[12px]"
              >
                <option value="tool_execution">
                  {locale === 'zh' ? '工具执行（查数与业务调用）' : 'Tool Execution'}
                </option>
                <option value="interview_spec">
                  {locale === 'zh' ? '复杂业务需求分析' : 'Business Requirement Analysis'}
                </option>
                <option value="tacit_rule_extraction">
                  {locale === 'zh' ? '人工经验规则提炼' : 'Expert Rule Extraction'}
                </option>
              </select>
              <button
                type="button"
                disabled={routingBusy}
                onClick={() => void handleRunRouteTest()}
                className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm shrink-0"
              >
                <Route className="h-3.5 w-3.5 text-blue-600" />
                <span>{locale === 'zh' ? '测试分配' : 'Test'}</span>
              </button>
            </div>
            {routeResult ? (
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11.5px] text-slate-600">
                <div className="flex items-center justify-between font-mono text-[11px]">
                  <span className={routeResult.ok ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>
                    {routeResult.slot ? `SLOT: ${routeResult.slot}` : 'ROUTE'}
                  </span>
                  {routeResult.model ? <span className="text-slate-500">{routeResult.model}</span> : null}
                </div>
                <p className="mt-1 leading-snug text-slate-700">{routeResult.text}</p>
              </div>
            ) : null}
          </div>

          {/* 4-Step Discrete 3-Second Protocol Probe */}
          <div className="mt-auto space-y-2.5 border-t border-slate-100 p-4">
            <div className="grid grid-cols-4 gap-1.5" aria-label={locale === 'zh' ? '4步探针进度' : '4-step probe progress'}>
              {PROBE_STEPS.map((st) => {
                const done = probeStep >= st.step
                const active = probing && probeStep === st.step
                return (
                  <div
                    key={st.step}
                    className={`rounded-md border px-1.5 py-1 text-center text-[10.5px] font-medium transition-colors ${
                      active
                        ? 'border-blue-500 bg-blue-50 font-semibold text-blue-700'
                        : done
                          ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                          : 'border-slate-200 bg-slate-50/60 text-slate-400'
                    }`}
                  >
                    {locale === 'zh' ? st.zh : st.en}
                  </div>
                )
              })}
            </div>
            <button
              type="button"
              onClick={onRunProbe}
              disabled={probing}
              className="fde-primary-cta relative flex w-full items-center justify-center gap-2 overflow-hidden py-2 text-[13px] cursor-pointer"
            >
              {probing && (
                <span
                  className="absolute inset-y-0 left-0 bg-white/20 transition-all duration-200"
                  style={{ width: `${probePct}%` }}
                />
              )}
              <Zap className="relative z-10 h-4 w-4" />
              <span className="relative z-10">
                {probing ? `${copy.probing} ${probePct}%` : copy.runProbe}
              </span>
            </button>
          </div>
        </section>
      </div>

      {/* Slide-Over Right Drawer: Project Detail & Governance */}
      <StudioDrawer
        open={detailProject !== null}
        title={detailProject ? `${detailProject.name} · ${locale === 'zh' ? '项目治理详情' : 'Project Detail'}` : ''}
        subtitle={
          detailProject
            ? `${detailProject.slug} · ${detailProject.workspace_path}`
            : undefined
        }
        closeLabel={copy.close}
        onClose={() => {
          setDetailProject(null)
          setConfirmDeleteId(null)
        }}
        footer={
          detailProject ? (
            <>
              <button
                type="button"
                disabled={savingDetail}
                onClick={() => void handleConfirmDeleteProject(detailProject.id)}
                className={`dsh-prim-btn dsh-prim-btn--sm mr-auto ${
                  confirmDeleteId === detailProject.id
                    ? 'border border-rose-600 bg-rose-600 text-white'
                    : 'dsh-prim-btn--outline text-rose-700'
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>
                  {confirmDeleteId === detailProject.id
                    ? locale === 'zh'
                      ? '再次点击确认删除'
                      : 'Click again to confirm delete'
                    : locale === 'zh'
                      ? '删除项目'
                      : 'Delete'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDetailProject(null)}
                className="dsh-prim-btn dsh-prim-btn--outline"
              >
                {copy.cancel}
              </button>
              <button
                type="button"
                disabled={savingDetail || !editProjName.trim()}
                onClick={() => void handleSaveProjectDetail()}
                className="dsh-prim-btn dsh-prim-btn--primary"
              >
                {savingDetail ? copy.saving : locale === 'zh' ? '保存项目配置' : 'Save Changes'}
              </button>
            </>
          ) : null
        }
      >
        {detailProject ? (
          <div className="space-y-4">
            <div>
              <label htmlFor="fde-edit-proj-name" className="mb-1 block text-[12.5px] font-medium text-slate-700">
                {copy.projectNameLabel}
              </label>
              <input
                id="fde-edit-proj-name"
                type="text"
                value={editProjName}
                onChange={(e) => setEditProjName(e.target.value)}
                className="dsh-prim-input"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="fde-edit-proj-status" className="mb-1 block text-[12.5px] font-medium text-slate-700">
                  {locale === 'zh' ? '生命周期状态' : 'Lifecycle Status'}
                </label>
                <select
                  id="fde-edit-proj-status"
                  value={editProjStatus}
                  onChange={(e) =>
                    setEditProjStatus(e.target.value as NonNullable<ProjectRecord['status']>)
                  }
                  className="dsh-prim-input"
                >
                  <option value="draft">{locale === 'zh' ? '草稿 (draft)' : 'Draft'}</option>
                  <option value="building">{locale === 'zh' ? '建设中 (building)' : 'Building'}</option>
                  <option value="staging">{locale === 'zh' ? '预发联调 (staging)' : 'Staging'}</option>
                  <option value="released">{locale === 'zh' ? '已发布 (released)' : 'Released'}</option>
                  <option value="archived">{locale === 'zh' ? '已归档 (archived)' : 'Archived'}</option>
                </select>
              </div>
              <div>
                <label htmlFor="fde-edit-proj-risk" className="mb-1 block text-[12.5px] font-medium text-slate-700">
                  {locale === 'zh' ? '风险等级' : 'Risk Level'}
                </label>
                <select
                  id="fde-edit-proj-risk"
                  value={editProjRisk}
                  onChange={(e) =>
                    setEditProjRisk(e.target.value as NonNullable<ProjectRecord['risk_level']>)
                  }
                  className="dsh-prim-input"
                >
                  <option value="low">{locale === 'zh' ? '低风险 (low)' : 'Low'}</option>
                  <option value="medium">{locale === 'zh' ? '中风险 (medium)' : 'Medium'}</option>
                  <option value="high">{locale === 'zh' ? '高风险 (high)' : 'High'}</option>
                  <option value="critical">{locale === 'zh' ? '极高风险 (critical)' : 'Critical'}</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="fde-edit-eval-id" className="mb-1 block text-[12.5px] font-medium text-slate-700">
                {locale === 'zh' ? '绑定 8798 评测项目 ID' : 'Bound 8798 Eval Project ID'}
              </label>
              <input
                id="fde-edit-eval-id"
                type="text"
                value={editEvalProjectId}
                onChange={(e) => setEditEvalProjectId(e.target.value)}
                placeholder="eval-retail-crm-v1"
                className="dsh-prim-input font-mono text-[12px]"
              />
            </div>

            <div>
              <label htmlFor="fde-edit-remarks" className="mb-1 block text-[12.5px] font-medium text-slate-700">
                {locale === 'zh' ? '交付备注与合规说明' : 'Delivery Notes & Compliance Remarks'}
              </label>
              <textarea
                id="fde-edit-remarks"
                rows={4}
                value={editProjRemarks}
                onChange={(e) => setEditProjRemarks(e.target.value)}
                placeholder={
                  locale === 'zh'
                    ? '记录行方对接人、窗口期、核心只读域约束等...'
                    : 'Record bank owner, deployment window, and protected domain constraints...'
                }
                className="dsh-prim-input text-[12.5px]"
              />
            </div>
          </div>
        ) : null}
      </StudioDrawer>

      {/* Create New Project Modal */}
      <StudioModal
        open={createOpen}
        title={copy.createProjectTitle}
        description={copy.createProjectDesc}
        closeLabel={copy.close}
        onClose={() => setCreateOpen(false)}
      >
        <form className="space-y-4" onSubmit={(e) => void handleCreateSubmit(e)}>
          <div>
            <label htmlFor="fde-new-proj-name" className="mb-1.5 block text-[13px] font-medium text-slate-700">
              {copy.projectNameLabel}
            </label>
            <input
              id="fde-new-proj-name"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={locale === 'zh' ? '例如：私行财富顾问智能体' : 'e.g. Private Wealth Advisor Agent'}
              className="dsh-prim-input"
              required
            />
          </div>
          <div>
            <label htmlFor="fde-new-proj-slug" className="mb-1.5 block text-[13px] font-medium text-slate-700">
              {copy.projectSlugLabel}
            </label>
            <input
              id="fde-new-proj-slug"
              type="text"
              value={newSlug}
              onChange={(e) => setNewSlug(e.target.value.toLowerCase())}
              placeholder="private-wealth-agent"
              className="dsh-prim-input font-mono"
              required
            />
          </div>
          {formError ? (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-700">
              {formError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="dsh-prim-btn dsh-prim-btn--outline"
            >
              {copy.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="dsh-prim-btn dsh-prim-btn--primary"
            >
              {submitting ? copy.saving : copy.createProjectSubmit}
            </button>
          </div>
        </form>
      </StudioModal>

      {/* Add / Edit Intranet LLM Profile Modal */}
      <StudioModal
        open={llmModalOpen}
        title={
          editingLlmId
            ? locale === 'zh'
              ? '编辑行内模型配置'
              : 'Edit Intranet Model'
            : locale === 'zh'
              ? '添加行内模型'
              : 'Add Intranet Model'
        }
        description={
          locale === 'zh'
            ? '支持复杂推理、工具执行与知识检索三类分工；访问密钥加密保存并脱敏显示。'
            : 'Supports reasoning, tool execution, and semantic search roles; keys are encrypted at rest.'
        }
        closeLabel={copy.close}
        onClose={() => setLlmModalOpen(false)}
      >
        <form className="space-y-3.5" onSubmit={(e) => void handleLlmSubmit(e)}>
          <div>
            <label htmlFor="fde-llm-name" className="mb-1 block text-[12.5px] font-medium text-slate-700">
              {locale === 'zh' ? '模型显示名称' : 'Display Name'}
            </label>
            <input
              id="fde-llm-name"
              type="text"
              value={llmName}
              onChange={(e) => setLlmName(e.target.value)}
              placeholder={locale === 'zh' ? '例如：行内向量检索模型 (BGE-M3)' : 'e.g. Qwen2.5-72B-Instruct'}
              className="dsh-prim-input"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="fde-llm-role" className="mb-1 block text-[12.5px] font-medium text-slate-700">
                {locale === 'zh' ? '承担分工' : 'Model Role'}
              </label>
              <select
                id="fde-llm-role"
                value={llmRole}
                onChange={(e) =>
                  setLlmRole(e.target.value as 'fast_tool' | 'reasoning' | 'embedding')
                }
                className="dsh-prim-input"
              >
                <option value="fast_tool">工具执行（查数与调用）</option>
                <option value="reasoning">深度推理（复杂分析）</option>
                <option value="embedding">知识检索（向量召回）</option>
              </select>
            </div>
            <div>
              <label htmlFor="fde-llm-provider" className="mb-1 block text-[12.5px] font-medium text-slate-700">
                {locale === 'zh' ? '部署引擎' : 'Engine'}
              </label>
              <select
                id="fde-llm-provider"
                value={llmProvider}
                onChange={(e) =>
                  setLlmProvider(e.target.value as 'vllm' | 'ollama' | 'deepseek' | 'qwen' | 'openai_compat')
                }
                className="dsh-prim-input"
              >
                <option value="vllm">vLLM</option>
                <option value="deepseek">DeepSeek</option>
                <option value="qwen">Qwen</option>
                <option value="ollama">Ollama</option>
                <option value="openai_compat">OpenAI Compat</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="fde-llm-url" className="mb-1 block text-[12.5px] font-medium text-slate-700">
              {locale === 'zh' ? '内网推理地址 (Base URL)' : 'Intranet Base URL'}
            </label>
            <input
              id="fde-llm-url"
              type="url"
              value={llmBaseUrl}
              onChange={(e) => setLlmBaseUrl(e.target.value)}
              className="dsh-prim-input font-mono text-[12px]"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="fde-llm-model" className="mb-1 block text-[12.5px] font-medium text-slate-700">
                {locale === 'zh' ? '模型标识' : 'Model Name'}
              </label>
              <input
                id="fde-llm-model"
                type="text"
                value={llmModelName}
                onChange={(e) => setLlmModelName(e.target.value)}
                className="dsh-prim-input font-mono text-[12px]"
                required
              />
            </div>
            <div>
              <label htmlFor="fde-llm-key" className="mb-1 block text-[12.5px] font-medium text-slate-700">
                {editingLlmId
                  ? locale === 'zh'
                    ? 'API Key（留空则沿用原密钥）'
                    : 'API Key (leave blank to keep)'
                  : 'API Key'}
              </label>
              <input
                id="fde-llm-key"
                type="password"
                value={llmApiKey}
                onChange={(e) => setLlmApiKey(e.target.value)}
                placeholder="sk-intranet-..."
                className="dsh-prim-input font-mono text-[12px]"
                required={!editingLlmId}
              />
            </div>
          </div>
          {llmFormError ? (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-700">
              {llmFormError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setLlmModalOpen(false)}
              className="dsh-prim-btn dsh-prim-btn--outline"
            >
              {copy.cancel}
            </button>
            <button
              type="submit"
              disabled={llmSubmitting}
              className="dsh-prim-btn dsh-prim-btn--primary"
            >
              {llmSubmitting ? copy.saving : locale === 'zh' ? '加密保存' : 'Save Encrypted'}
            </button>
          </div>
        </form>
      </StudioModal>

      {/* Phase 2 Branch Gated Merge (L0-L4) & Snapshot Rollback Modal */}
      <StudioModal
        open={branchModalOpen}
        title={locale === 'zh' ? '版本合并质检与一键回退' : 'Version Merge Checks & Rollback'}
        description={
          locale === 'zh'
            ? `合并至正式主分支前自动核验 5 级上线质检是否全部通过，并支持随时无损回退至历史版本（当前：${activeProject?.slug ?? ''} · ${activeProject?.active_branch ?? ''}）。`
            : `Checks all 5 pre-release stages before merging to main, with safe rollback to any snapshot.`
        }
        closeLabel={copy.close}
        onClose={() => setBranchModalOpen(false)}
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[13px] font-bold text-slate-900">
                {locale === 'zh' ? '5 级上线质检状态' : '5-Stage Quality Check Status'}
              </div>
              <span
                className={`font-mono text-[11.5px] font-semibold ${
                  branchGate?.allPassed ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {branchGate?.allPassed
                  ? locale === 'zh'
                    ? '全部通过'
                    : 'ALL PASSED'
                  : locale === 'zh'
                    ? '尚有待通过项'
                    : 'CHECKS REQUIRED'}
              </span>
            </div>

            <div className="grid grid-cols-5 gap-2">
              {(['L0', 'L1', 'L2', 'L3', 'L4_SYNC'] as const).map((lvl) => {
                const status = branchGate?.gates?.[lvl] ?? 'missing'
                return (
                  <div
                    key={lvl}
                    className={`rounded-lg border px-2 py-2 text-center ${
                      status === 'pass'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : status === 'fail'
                          ? 'border-rose-200 bg-rose-50 text-rose-800'
                          : 'border-amber-200 bg-amber-50 text-amber-800'
                    }`}
                  >
                    <div className="font-mono text-[11px] font-bold">{lvl}</div>
                    <div className="mt-0.5 text-[10.5px]">
                      {status === 'pass'
                        ? locale === 'zh'
                          ? '通过'
                          : 'PASS'
                        : status === 'fail'
                          ? locale === 'zh'
                            ? '未通过'
                            : 'FAIL'
                          : locale === 'zh'
                            ? '待核验'
                            : 'PENDING'}
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[12px] text-slate-600">
                {branchGate?.allPassed
                  ? locale === 'zh'
                    ? '各项质检均已通过，可安全合并至主分支。'
                    : 'All quality checks passed.'
                  : locale === 'zh'
                    ? `待完成质检：${(branchGate?.missingOrFailed ?? []).join(', ') || 'L4_SYNC'}（前往「平台对接与发布」完成一次同步即可点亮）`
                    : `Pending checks: ${(branchGate?.missingOrFailed ?? []).join(', ')}`}
              </span>
              <button
                type="button"
                disabled={branchBusy || !activeProject}
                onClick={() => void handleExecuteGatedMerge()}
                className="dsh-prim-btn dsh-prim-btn--primary dsh-prim-btn--sm"
              >
                <GitMerge className="h-3.5 w-3.5" />
                <span>{locale === 'zh' ? '安全合并至主分支' : 'Merge to main'}</span>
              </button>
            </div>
          </div>

          {branchFeedback ? (
            <div
              role="status"
              className={`rounded-lg border px-3.5 py-2.5 text-[12.5px] ${
                branchFeedback.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {branchFeedback.text}
            </div>
          ) : null}

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[13px] font-bold text-slate-900">
              <History className="h-4 w-4 text-slate-500" />
              <span>{locale === 'zh' ? '历史版本快照（无损回退）' : 'Version Snapshots (Safe Rollback)'}</span>
            </div>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {snapshots.length === 0 ? (
                <div className="px-4 py-6 text-center text-[12.5px] text-slate-500">
                  {branchBusy ? copy.loading : locale === 'zh' ? '暂无提交记录' : 'No snapshots yet'}
                </div>
              ) : (
                snapshots.map((snap) => (
                  <div
                    key={snap.sha}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[12px] font-bold text-blue-700">
                          {snap.shortSha}
                        </span>
                        <span className="truncate text-[12.5px] text-slate-800">{snap.message}</span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-400">{snap.date}</div>
                    </div>
                    <button
                      type="button"
                      disabled={branchBusy}
                      onClick={() => void handleRollbackSnapshot(snap.sha)}
                      className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm shrink-0"
                    >
                      {locale === 'zh' ? '回滚至此快照' : 'Rollback'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </StudioModal>

      {/* Phase 3 Banking Domain Asset Library (35 Production Skills + ECIF/DWS Wide-Table Contracts) */}
      <StudioModal
        open={templateModalOpen}
        title={
          locale === 'zh'
            ? `银行行业资产模板库（4 大领域 · ${totalBankSkills} 个生产级 Skill）`
            : `Banking Domain Asset Library (4 Domains · ${totalBankSkills} Production Skills)`
        }
        description={
          locale === 'zh'
            ? '内置 ECIF/DWS 宽表契约与生产级红线约束，支持新行入场按需勾选剪裁并一键写入当前项目工作区。'
            : 'Pre-built ECIF/DWS wide-table contracts and production Skills ready for selective tailoring.'
        }
        closeLabel={copy.close}
        onClose={() => setTemplateModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setTemplateModalOpen(false)}
              className="dsh-prim-btn dsh-prim-btn--outline"
            >
              {copy.cancel}
            </button>
            <button
              type="button"
              disabled={applyingTpl || !activeProject || selectedSkillSlugs.length === 0}
              onClick={() => void handleApplySelectedTemplate()}
              className="dsh-prim-btn dsh-prim-btn--primary"
            >
              {applyingTpl
                ? copy.saving
                : locale === 'zh'
                  ? `按需剪裁导入 (${selectedSkillSlugs.length} 个 Skill)`
                  : `Import Selected (${selectedSkillSlugs.length} Skills)`}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {bankTemplates.map((tpl) => {
              const active = tpl.id === selectedTplId
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleSelectDomainTemplate(tpl)}
                  className={`rounded-lg border px-3 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300'
                  }`}
                >
                  {tpl.id} ({tpl.starterSkills.length})
                </button>
              )
            })}
          </div>

          {activeTemplate ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13.5px] font-bold text-slate-900">{activeTemplate.name}</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {locale === 'zh' ? '只读保护域：' : 'Protected: '}
                    {activeTemplate.protectedCoreDomains.join(', ')}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {activeTemplate.wideTables.map((wt) => (
                    <div
                      key={wt.tableName}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11.5px]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                        <span className="font-bold text-blue-700">
                          [{wt.layer}] {wt.tableName}
                        </span>
                        <span className="text-slate-500">
                          PK: {wt.primaryKey.join('+')} · SLA: {wt.freshnessSla}
                        </span>
                      </div>
                      <div className="mt-1 truncate font-mono text-[11px] text-slate-500">
                        Cols: {wt.columns.join(', ')}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-[12.5px]">
                  <span className="font-semibold text-slate-800">
                    {locale === 'zh'
                      ? `勾选需剪裁导入的生产级 Skill（已选 ${selectedSkillSlugs.length}/${activeTemplate.starterSkills.length}）`
                      : `Select production Skills (${selectedSkillSlugs.length}/${activeTemplate.starterSkills.length})`}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedSkillSlugs(activeTemplate.starterSkills.map((s) => s.slug))
                      }
                      className="text-[11.5px] font-medium text-blue-600 hover:underline cursor-pointer"
                    >
                      {locale === 'zh' ? '全选' : 'All'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedSkillSlugs([])}
                      className="text-[11.5px] font-medium text-slate-500 hover:underline cursor-pointer"
                    >
                      {locale === 'zh' ? '清空' : 'Clear'}
                    </button>
                  </div>
                </div>
                <div className="grid max-h-[260px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                  {activeTemplate.starterSkills.map((sk) => {
                    const checked = selectedSkillSlugs.includes(sk.slug)
                    return (
                      <label
                        key={sk.slug}
                        className={`flex items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                          checked
                            ? 'border-blue-300 bg-blue-50/50'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSkillSlug(sk.slug)}
                          className="mt-1 h-3.5 w-3.5 accent-blue-600"
                        />
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-semibold text-slate-900">
                            {sk.label}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {sk.slug} · {sk.category}
                          </div>
                          <p className="mt-0.5 text-[11.5px] leading-snug text-slate-600">
                            {sk.summary}
                          </p>
                        </div>
                      </label>
                    )
                  })}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </StudioModal>

      <HostCompatModal
        open={hostCompatOpen}
        locale={locale}
        activeProject={activeProject}
        onClose={() => setHostCompatOpen(false)}
        onNotify={onNotify}
      />
    </div>
  )
}
