import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, Shield, X } from 'lucide-react'
import { FdeHeader } from './studio/FdeHeader.tsx'
import type { StudioLocaleCode } from './studio/StudioModal.tsx'
import { getFdeCopy } from './studio/i18n.ts'
import {
  CLIENT_ROLES,
  canPerform,
  getDeniedGuidance,
  type FdePermission,
  type FdeUserRole,
} from './studio/rbac-client.ts'
import type { FdePageId } from './studio/studio-data.ts'
import { EvalFlywheelView } from './studio/views/EvalFlywheelView.tsx'
import { OntologySandboxView } from './studio/views/OntologySandboxView.tsx'
import { PlatformDeployView } from './studio/views/PlatformDeployView.tsx'
import { ProjectsView } from './studio/views/ProjectsView.tsx'
import { SkillsAgentView } from './studio/views/SkillsAgentView.tsx'
import { SpecDataView } from './studio/views/SpecDataView.tsx'
import {
  setActiveApiRole,
  type LlmProfileRecord,
  type LlmRouteDecisionPayload,
  type ProjectRecord,
} from './studio-api/fde.ts'
import {
  checkoutStudioBranch,
  createStudioLlmProfile,
  createStudioProject,
  deleteStudioLlmProfile,
  deleteStudioProject,
  loadStudioBootstrap,
  probeStudioLlm,
  routeStudioLlm,
  updateStudioLlmProfile,
  updateStudioProject,
} from './studio-api/studio-bridge.ts'

export interface FdeStudioWorkbenchProps {
  initialPage?: FdePageId
  locale?: StudioLocaleCode
  onNavigate?: (page: FdePageId) => void
}

interface ToastItem {
  id: number
  title: string
  detail?: string
  tone: 'info' | 'success' | 'warning'
}

const NEXT_STAGE_PAGE: Record<FdePageId, FdePageId | null> = {
  projects: 'spec',
  spec: 'ontology',
  ontology: 'skills',
  skills: 'platform',
  platform: null,
  eval: null,
}

export default function FdeStudioWorkbench({
  initialPage = 'projects',
  locale = 'zh',
  onNavigate,
}: FdeStudioWorkbenchProps): ReactNode {
  const copy = useMemo(() => getFdeCopy(locale), [locale])
  const [page, setPage] = useState<FdePageId>(initialPage)
  const [activeRole, setActiveRole] = useState<FdeUserRole>('fde_engineer')
  const [projects, setProjects] = useState<ProjectRecord[]>([])
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null)
  const [profiles, setProfiles] = useState<LlmProfileRecord[]>([])
  const [loadingBootstrap, setLoadingBootstrap] = useState(true)
  const [probing, setProbing] = useState(false)
  const [probePct, setProbePct] = useState(0)
  const [probeStep, setProbeStep] = useState<0 | 1 | 2 | 3 | 4>(0)
  const [deployModalOpen, setDeployModalOpen] = useState(false)
  const [evalExportCount, setEvalExportCount] = useState(0)
  const [toast, setToast] = useState<ToastItem | null>(null)
  const toastTimerRef = useRef<number | null>(null)

  useEffect(() => {
    setPage(initialPage)
  }, [initialPage])

  const showToast = useCallback(
    (title: string, detail?: string, tone: 'info' | 'success' | 'warning' = 'success') => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current)
      }
      setToast({ id: Date.now(), title, detail, tone })
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null)
        toastTimerRef.current = null
      }, 4200)
    },
    [],
  )

  const guardPermission = useCallback(
    (perm: FdePermission): boolean => {
      if (canPerform(activeRole, perm)) return true
      const guidance = getDeniedGuidance(activeRole, perm, locale)
      showToast(guidance.title, guidance.detail, 'warning')
      return false
    },
    [activeRole, locale, showToast],
  )

  const handleSelectRole = useCallback(
    (nextRole: FdeUserRole) => {
      setActiveRole(nextRole)
      setActiveApiRole(nextRole)
      const info = CLIENT_ROLES[nextRole]
      showToast(
        locale === 'zh' ? `已切换岗位视图：${info.labelZh}` : `Switched role view: ${info.labelEn}`,
        locale === 'zh' ? info.descZh : info.descEn,
        info.readOnly ? 'warning' : 'info',
      )
    },
    [locale, showToast],
  )

  const refreshBootstrap = useCallback(async (preferredProjectId?: string) => {
    const res = await loadStudioBootstrap()
    setLoadingBootstrap(false)
    if (res.ok && res.data) {
      setProjects(res.data.projects)
      setProfiles(res.data.profiles)
      setActiveProjectId((prev) => {
        if (preferredProjectId && res.data!.projects.some((p) => p.id === preferredProjectId)) {
          return preferredProjectId
        }
        if (prev && res.data!.projects.some((p) => p.id === prev)) {
          return prev
        }
        return res.data!.projects[0]?.id ?? null
      })
    }
  }, [])

  useEffect(() => {
    setActiveApiRole(activeRole)
    void refreshBootstrap()
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshBootstrap])

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null,
    [projects, activeProjectId],
  )

  const navigateTo = useCallback(
    (nextPage: FdePageId) => {
      setPage(nextPage)
      onNavigate?.(nextPage)
    },
    [onNavigate],
  )

  const handleSelectProject = useCallback(
    (project: ProjectRecord) => {
      setActiveProjectId(project.id)
      showToast(copy.projectSwitched, `${project.name} · ${project.active_branch}`, 'info')
    },
    [copy.projectSwitched, showToast],
  )

  const handleToggleBranch = useCallback(
    async (projectId: string) => {
      if (!guardPermission('project:write')) return
      const targetProj = projects.find((p) => p.id === projectId)
      if (!targetProj) return
      const nextBranch = targetProj.active_branch === 'main' ? 'staging' : 'main'
      const res = await checkoutStudioBranch(projectId, nextBranch, true)
      if (res.ok) {
        await refreshBootstrap(projectId)
        showToast(
          locale === 'zh' ? '已切换工作分支' : 'Switched working branch',
          `${targetProj.slug} → ${nextBranch}`,
          'success',
        )
      } else {
        showToast(
          locale === 'zh' ? '分支切换失败' : 'Branch checkout failed',
          res.message,
          'warning',
        )
      }
    },
    [guardPermission, locale, projects, refreshBootstrap, showToast],
  )

  const handleCreateProject = useCallback(
    async (slug: string, name: string): Promise<{ ok: boolean; error?: string }> => {
      if (!guardPermission('project:write')) {
        return { ok: false, error: getDeniedGuidance(activeRole, 'project:write', locale).title }
      }
      const res = await createStudioProject(slug, name)
      if (!res.ok) {
        return { ok: false, error: res.message }
      }
      const createdId = (res.data as { project?: { id?: string } } | null)?.project?.id
      await refreshBootstrap(createdId)
      showToast(copy.projectCreated, `${name} (${slug})`, 'success')
      return { ok: true }
    },
    [activeRole, copy.projectCreated, guardPermission, locale, refreshBootstrap, showToast],
  )

  const handleUpdateProject = useCallback(
    async (
      projectId: string,
      patch: {
        name?: string
        status?: ProjectRecord['status']
        riskLevel?: ProjectRecord['risk_level']
        remarks?: string
        workbenchEvalProjectId?: string | null
      },
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!guardPermission('project:write')) {
        return { ok: false, error: getDeniedGuidance(activeRole, 'project:write', locale).title }
      }
      const res = await updateStudioProject(projectId, patch)
      if (!res.ok) {
        showToast(locale === 'zh' ? '更新项目失败' : 'Update failed', res.message, 'warning')
        return { ok: false, error: res.message }
      }
      await refreshBootstrap(projectId)
      showToast(
        locale === 'zh' ? '项目信息已保存' : 'Project settings saved',
        patch.name ?? patch.workbenchEvalProjectId ?? undefined,
        'success',
      )
      return { ok: true }
    },
    [activeRole, guardPermission, locale, refreshBootstrap, showToast],
  )

  const handleDeleteProject = useCallback(
    async (projectId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!guardPermission('project:delete')) {
        return { ok: false, error: getDeniedGuidance(activeRole, 'project:delete', locale).title }
      }
      const res = await deleteStudioProject(projectId)
      if (!res.ok) {
        showToast(locale === 'zh' ? '删除项目失败' : 'Delete failed', res.message, 'warning')
        return { ok: false, error: res.message }
      }
      await refreshBootstrap()
      showToast(locale === 'zh' ? '已删除项目记录' : 'Project deleted', undefined, 'info')
      return { ok: true }
    },
    [activeRole, guardPermission, locale, refreshBootstrap, showToast],
  )

  const handleCreateLlmProfile = useCallback(
    async (input: {
      name: string
      role: 'reasoning' | 'fast_tool' | 'embedding'
      provider: 'openai_compat' | 'vllm' | 'ollama' | 'deepseek' | 'qwen'
      baseUrl: string
      modelName: string
      apiKey: string
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!guardPermission('llm:manage')) {
        return { ok: false, error: getDeniedGuidance(activeRole, 'llm:manage', locale).title }
      }
      const res = await createStudioLlmProfile(input)
      if (!res.ok) {
        return { ok: false, error: res.message }
      }
      await refreshBootstrap()
      showToast(
        locale === 'zh' ? '行内模型已加密保存' : 'Model saved securely',
        `${input.name} (${input.role})`,
        'success',
      )
      return { ok: true }
    },
    [activeRole, guardPermission, locale, refreshBootstrap, showToast],
  )

  const handleUpdateLlmProfile = useCallback(
    async (
      profileId: string,
      patch: {
        name?: string
        role?: 'reasoning' | 'fast_tool' | 'embedding'
        provider?: 'openai_compat' | 'vllm' | 'ollama' | 'deepseek' | 'qwen'
        baseUrl?: string
        modelName?: string
        apiKey?: string
      },
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!guardPermission('llm:manage')) {
        return { ok: false, error: getDeniedGuidance(activeRole, 'llm:manage', locale).title }
      }
      const res = await updateStudioLlmProfile(profileId, patch)
      if (!res.ok) {
        return { ok: false, error: res.message }
      }
      await refreshBootstrap()
      showToast(
        locale === 'zh' ? '行内模型配置已更新' : 'Model configuration updated',
        patch.name ?? patch.modelName,
        'success',
      )
      return { ok: true }
    },
    [activeRole, guardPermission, locale, refreshBootstrap, showToast],
  )

  const handleDeleteLlmProfile = useCallback(
    async (profileId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!guardPermission('llm:manage')) {
        return { ok: false, error: getDeniedGuidance(activeRole, 'llm:manage', locale).title }
      }
      const res = await deleteStudioLlmProfile(profileId)
      if (!res.ok) {
        showToast(locale === 'zh' ? '移除模型失败' : 'Delete failed', res.message, 'warning')
        return { ok: false, error: res.message }
      }
      await refreshBootstrap()
      showToast(locale === 'zh' ? '已移除该模型配置' : 'Model configuration removed', undefined, 'info')
      return { ok: true }
    },
    [activeRole, guardPermission, locale, refreshBootstrap, showToast],
  )

  const handleTestRoute = useCallback(
    async (
      task: 'tool_execution' | 'interview_spec' | 'ontology_draft' | 'tacit_rule_extraction',
    ): Promise<{ ok: boolean; decision: LlmRouteDecisionPayload | null; message: string }> => {
      const res = await routeStudioLlm(task)
      showToast(
        res.ok
          ? locale === 'zh'
            ? `已自动分配至 ${res.data?.profile.model_name ?? res.data?.slot}`
            : `Assigned to ${res.data?.profile.model_name ?? res.data?.slot}`
          : locale === 'zh'
            ? '模型分配检测异常'
            : 'Model assignment failed',
        res.message,
        res.ok ? 'success' : 'warning',
      )
      return { ok: res.ok, decision: res.data, message: res.message }
    },
    [locale, showToast],
  )

  const handleRunProbe = useCallback(async () => {
    if (probing) return
    if (!guardPermission('llm:probe')) return
    setProbing(true)
    setProbePct(22)
    setProbeStep(1)

    const t1 = window.setTimeout(() => {
      setProbeStep(2)
      setProbePct(52)
    }, 320)
    const t2 = window.setTimeout(() => {
      setProbeStep(3)
      setProbePct(80)
    }, 680)

    const targets = profiles.length > 0 ? profiles : []
    const results = await Promise.all(targets.map((p) => probeStudioLlm(p.id)))

    window.clearTimeout(t1)
    window.clearTimeout(t2)
    setProbeStep(4)
    setProbePct(100)
    await refreshBootstrap()

    window.setTimeout(() => {
      setProbing(false)
      setProbePct(0)
    }, 450)

    const anyOk = results.some((r) => r.ok)
    showToast(
      anyOk ? copy.probeDone : copy.probeFallback,
      locale === 'zh'
        ? '已完成 4 项模型连通自检（网络连通 → 能力确认 → 长度校验 → 综合结论）'
        : 'Completed 4-step model check (connection → capabilities → context length → verdict)',
      'success',
    )
  }, [copy.probeDone, copy.probeFallback, guardPermission, locale, probing, profiles, refreshBootstrap, showToast])

  const handleHeaderPrimaryAction = useCallback(() => {
    const next = NEXT_STAGE_PAGE[page]
    if (next) {
      navigateTo(next)
      return
    }
    if (page === 'platform') {
      setDeployModalOpen(true)
      return
    }
    if (page === 'eval') {
      if (!guardPermission('prr:export')) return
      setEvalExportCount((c) => c + 1)
    }
  }, [guardPermission, navigateTo, page])

  const currentRoleInfo = CLIENT_ROLES[activeRole]
  const showRoleNotice =
    activeRole === 'observer' || activeRole === 'auditor' || activeRole === 'biz_expert'

  return (
    <div className="fde-canvas-shell flex min-h-full flex-col">
      <FdeHeader
        locale={locale}
        copy={copy}
        activePage={page}
        activeRole={activeRole}
        projects={projects}
        profiles={profiles}
        activeProject={activeProject}
        onSelectProject={handleSelectProject}
        onSelectRole={handleSelectRole}
        onNavigate={navigateTo}
        onPrimaryAction={handleHeaderPrimaryAction}
      />

      {showRoleNotice ? (
        <div
          role="note"
          className={`border-b px-4 py-2 text-[12.5px] sm:px-6 ${
            activeRole === 'observer'
              ? 'border-amber-200/90 bg-amber-50/90 text-amber-950'
              : 'border-blue-200/80 bg-blue-50/75 text-blue-950'
          }`}
        >
          <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="font-semibold">
                {locale === 'zh'
                  ? `当前岗位视图：${currentRoleInfo.labelZh}（${currentRoleInfo.badgeZh}）`
                  : `Active Role View: ${currentRoleInfo.labelEn} (${currentRoleInfo.badgeEn})`}
              </span>
              <span className="hidden text-[12px] opacity-80 sm:inline">
                — {locale === 'zh' ? currentRoleInfo.descZh : currentRoleInfo.descEn}
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleSelectRole('fde_engineer')}
              className="shrink-0 font-semibold underline-offset-2 hover:underline cursor-pointer"
            >
              {locale === 'zh' ? '切回交付工程师' : 'Switch to Delivery Engineer'}
            </button>
          </div>
        </div>
      ) : null}

      <div key={page} className="fde-view-enter flex w-full flex-1 flex-col px-4 py-4 sm:px-5 sm:py-4">
        {page === 'projects' ? (
          <ProjectsView
            locale={locale}
            copy={copy}
            activeRole={activeRole}
            loading={loadingBootstrap}
            projects={projects}
            activeProject={activeProject}
            profiles={profiles}
            probing={probing}
            probePct={probePct}
            probeStep={probeStep}
            guardPermission={guardPermission}
            onSelectProject={handleSelectProject}
            onToggleBranch={handleToggleBranch}
            onCreateProject={handleCreateProject}
            onUpdateProject={handleUpdateProject}
            onDeleteProject={handleDeleteProject}
            onCreateLlmProfile={handleCreateLlmProfile}
            onUpdateLlmProfile={handleUpdateLlmProfile}
            onDeleteLlmProfile={handleDeleteLlmProfile}
            onTestRoute={handleTestRoute}
            onRunProbe={() => {
              void handleRunProbe()
            }}
            onNotify={(msg, tone) => showToast(msg, undefined, tone ?? 'success')}
            onRefresh={() => {
              void refreshBootstrap()
            }}
          />
        ) : page === 'spec' ? (
          <SpecDataView
            locale={locale}
            copy={copy}
            activeRole={activeRole}
            activeProject={activeProject}
            guardPermission={guardPermission}
            onToast={showToast}
          />
        ) : page === 'ontology' ? (
          <OntologySandboxView
            locale={locale}
            copy={copy}
            activeRole={activeRole}
            activeProject={activeProject}
            guardPermission={guardPermission}
            onToast={showToast}
          />
        ) : page === 'skills' ? (
          <SkillsAgentView
            locale={locale}
            copy={copy}
            activeRole={activeRole}
            activeProject={activeProject}
            guardPermission={guardPermission}
            onNotify={(msg, tone) => showToast(msg, undefined, tone ?? 'success')}
          />
        ) : page === 'platform' ? (
          <PlatformDeployView
            locale={locale}
            copy={copy}
            activeRole={activeRole}
            activeProject={activeProject}
            deployModalOpen={deployModalOpen}
            guardPermission={guardPermission}
            onCloseDeployModal={() => setDeployModalOpen(false)}
            onOpenDeployModal={() => setDeployModalOpen(true)}
            onNotify={(msg, tone) => showToast(msg, undefined, tone ?? 'success')}
          />
        ) : (
          <EvalFlywheelView
            locale={locale}
            copy={copy}
            activeRole={activeRole}
            activeProject={activeProject}
            guardPermission={guardPermission}
            onUpdateProject={handleUpdateProject}
            onNotify={(msg, tone) => showToast(msg, undefined, tone ?? 'success')}
            exportTriggerCount={evalExportCount}
          />
        )}
      </div>

      {toast ? (
        <div
          key={toast.id}
          role="status"
          aria-live="polite"
          className="fde-toast-enter fixed right-4 bottom-4 z-50 flex max-w-md items-start gap-2.5 rounded-xl border border-slate-200/80 px-4 py-3 text-[13px] text-slate-800"
        >
          {toast.tone === 'warning' ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          ) : toast.tone === 'info' ? (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          )}
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-slate-900">{toast.title}</div>
            {toast.detail ? (
              <div className="mt-0.5 text-[12px] leading-snug text-slate-500">{toast.detail}</div>
            ) : null}
          </div>
          <button
            type="button"
            aria-label={copy.close}
            onClick={() => setToast(null)}
            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
    </div>
  )
}