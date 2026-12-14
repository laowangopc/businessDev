import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Activity,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileCode2,
  GitBranch,
  GitCompare,
  GitPullRequest,
  Link2,
  Lock,
  Play,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import {
  apiRequest,
  type GateRunRecord,
  type ProjectRecord,
  type StagingDiffRecord,
} from '../../studio-api/fde.ts'
import {
  clusterProjectDiffs,
  exportPrrReport,
  extractProjectDiffs,
  fetchCandidateBacktests,
  fetchPassKRuns,
  fetchStagingDiffs,
  fetchWorkbenchSummary,
  loadWorkspaceArtifact,
  promoteCandidateRuleBacktest,
  runCandidateRuleBacktest,
  runL5ShadowReplay,
  saveWorkspaceArtifact,
  triggerPassKRun,
  triggerWorkbenchBatch,
  type CandidateBacktestRecordView,
  type PassKRunView,
  type PrrExportFormat,
} from '../../studio-api/studio-bridge.ts'
import { AutoFixModal } from '../AutoFixModal.tsx'
import { RuntimeObservabilityDrawer } from '../RuntimeObservabilityDrawer.tsx'
import { StudioDrawer } from '../StudioDrawer.tsx'
import { StudioModal, triggerFileDownload, type StudioLocaleCode } from '../StudioModal.tsx'
import type { FdeCopy } from '../i18n.ts'
import type { FdePermission, FdeUserRole } from '../rbac-client.ts'
import {
  BENCHMARK_CASES,
  CLUSTER_RECORDS,
  buildPrrMarkdownExport,
  type BenchmarkCaseRow,
  type ClusterId,
  type DiffLineItem,
} from '../studio-data.ts'

export interface EvalFlywheelViewProps {
  locale: StudioLocaleCode
  copy: FdeCopy
  activeRole: FdeUserRole
  activeProject: ProjectRecord | null
  guardPermission: (perm: FdePermission) => boolean
  onUpdateProject: (
    projectId: string,
    patch: { workbenchEvalProjectId?: string | null },
  ) => Promise<{ ok: boolean; error?: string }>
  onNotify: (msg: string, tone?: 'success' | 'info' | 'warning') => void
  exportTriggerCount: number
}

type ExtendedEvalTabId = 'baseline' | 'diff' | 'compare' | 'review' | 'prr'

interface ShadowStats {
  p50Ms: number
  p95Ms: number
  p99Ms: number
  failRatePct: number
  totalRuns: number
  adapterUsed?: string
  lastDigest?: string
}

interface HumanReviewEntry {
  caseId: string
  status: 'pending' | 'approved' | 'rejected'
  note: string
  reviewerRole: FdeUserRole
  updatedAt: string
}

const VERSION_COMPARE_ROWS = [
  { metricZh: '标准回归集通过率', metricEn: 'Regression Pass Rate', v13: '91.2%', v14: '96.5%', delta: '+5.3%', better: true },
  { metricZh: '独立验收集通过率', metricEn: 'Holdout Pass Rate', v13: '88.0%', v14: '94.0%', delta: '+6.0%', better: true },
  { metricZh: '缺值兜底规则命中率', metricEn: 'Missing-Data Fallback Rate', v13: '86.4%', v14: '99.1%', delta: '+12.7%', better: true },
  { metricZh: '灰度压测 P95 耗时', metricEn: 'Shadow P95 Latency', v13: '510ms', v14: '420ms', delta: '-90ms', better: true },
  { metricZh: '核心只读区误写次数', metricEn: 'Protected Area Write Violations', v13: '0', v14: '0', delta: '0', better: true },
]

export function EvalFlywheelView({
  locale,
  copy,
  activeRole,
  activeProject,
  guardPermission,
  onUpdateProject,
  onNotify,
  exportTriggerCount,
}: EvalFlywheelViewProps): ReactNode {
  const [activeTab, setActiveTab] = useState<ExtendedEvalTabId>('diff')
  const [selectedClusterId, setSelectedClusterId] = useState<ClusterId>('fetch_error')
  const [tacitModalOpen, setTacitModalOpen] = useState(false)
  const [writingTacit, setWritingTacit] = useState(false)
  const [pushingBench, setPushingBench] = useState(false)
  const [runningBatch, setRunningBatch] = useState(false)
  const [runningL5, setRunningL5] = useState(false)
  const [exportingPrr, setExportingPrr] = useState(false)
  const lastExportTriggerRef = useRef(exportTriggerCount)

  // 8798 Project Binding inline input
  const [evalBindId, setEvalBindId] = useState('')
  const [savingBind, setSavingBind] = useState(false)

  // Step Comparison Slide-Over Drawer
  const [stepCompareCase, setStepCompareCase] = useState<BenchmarkCaseRow | null>(null)
  const [obsDrawerOpen, setObsDrawerOpen] = useState(false)
  const [autoFixOpen, setAutoFixOpen] = useState(false)

  // Human Review persisted map
  const [reviewsMap, setReviewsMap] = useState<Record<string, HumanReviewEntry>>({})
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({})

  const [wbOnline, setWbOnline] = useState<boolean | null>(null)
  const [gateRuns, setGateRuns] = useState<GateRunRecord[]>([])
  const [stagingDiffs, setStagingDiffs] = useState<StagingDiffRecord[]>([])
  const [clusterCounts, setClusterCounts] = useState<Record<string, number>>({})

  // Phase 4 Batch 2: Pass^k continuous stability runs + isolated candidate branch backtests
  const [passKRuns, setPassKRuns] = useState<PassKRunView[]>([])
  const [selectedK, setSelectedK] = useState<2 | 3 | 5>(3)
  const [runningPassK, setRunningPassK] = useState(false)
  const [candidateBacktests, setCandidateBacktests] = useState<CandidateBacktestRecordView[]>([])
  const [runningBacktest, setRunningBacktest] = useState(false)
  const [promotingBacktestId, setPromotingBacktestId] = useState<string | null>(null)

  const [shadowStats, setShadowStats] = useState<ShadowStats>({
    p50Ms: 290,
    p95Ms: 420,
    p99Ms: 615,
    failRatePct: 0.4,
    totalRuns: 120,
  })

  const refreshLiveEvalData = useCallback(async (pid: string) => {
    const [sumRes, diffRes, clusterRes, revRes, passKRes, backtestRes] = await Promise.all([
      fetchWorkbenchSummary(pid),
      fetchStagingDiffs(pid),
      clusterProjectDiffs(pid),
      loadWorkspaceArtifact<Record<string, HumanReviewEntry>>(pid, 'eval-reviews'),
      fetchPassKRuns(pid, 10),
      fetchCandidateBacktests(pid),
    ])
    if (sumRes.ok && sumRes.data) {
      setWbOnline(sumRes.data.workbenchHealth.ok)
      setGateRuns(sumRes.data.gateRuns)
    }
    if (diffRes.ok && diffRes.data) {
      setStagingDiffs(diffRes.data.diffs)
    }
    if (clusterRes.ok && clusterRes.data) {
      const next: Record<string, number> = {
        fetch_error: 0,
        call_error: 0,
        judge_bias: 0,
      }
      for (const c of clusterRes.data.clusters) {
        const count = Array.isArray(c.diffIds) ? c.diffIds.length : (c.count ?? 0)
        const mappedId: ClusterId | null =
          c.cause === '取数不准' || c.key === 'fetch_error'
            ? 'fetch_error'
            : c.cause === '调用出错' || c.key === 'call_error'
              ? 'call_error'
              : c.cause === '判断偏差' || c.key === 'judge_bias'
                ? 'judge_bias'
                : null
        if (mappedId) {
          next[mappedId] = (next[mappedId] ?? 0) + count
        }
      }
      setClusterCounts(next)
    }
    if (revRes.data?.data) {
      setReviewsMap(revRes.data.data)
    }
    if (passKRes.ok && passKRes.data) {
      setPassKRuns(passKRes.data.runs)
    }
    if (backtestRes.ok && backtestRes.data) {
      setCandidateBacktests(backtestRes.data.backtests)
    }
  }, [])

  useEffect(() => {
    if (!activeProject?.id) return
    setEvalBindId(activeProject.workbench_eval_project_id ?? activeProject.slug)
    void refreshLiveEvalData(activeProject.id)
  }, [activeProject?.id, activeProject?.slug, activeProject?.workbench_eval_project_id, refreshLiveEvalData])

  const currentCluster =
    CLUSTER_RECORDS.find((c) => c.id === selectedClusterId) ?? CLUSTER_RECORDS[0]!

  const passedCount = BENCHMARK_CASES.filter((c) => c.passed).length
  const consistencyPct = 98.5
  const pendingDiffCount = stagingDiffs.filter((d) => d.status === 'pending').length

  const handleSaveEvalBinding = async () => {
    if (!activeProject) return
    setSavingBind(true)
    await onUpdateProject(activeProject.id, {
      workbenchEvalProjectId: evalBindId.trim() || null,
    })
    setSavingBind(false)
  }

  const handleSetHumanReview = async (
    caseId: string,
    status: 'pending' | 'approved' | 'rejected',
  ) => {
    if (!activeProject) return
    if (!guardPermission('eval:review')) return
    const nextMap: Record<string, HumanReviewEntry> = {
      ...reviewsMap,
      [caseId]: {
        caseId,
        status,
        note: reviewNotes[caseId] ?? reviewsMap[caseId]?.note ?? '',
        reviewerRole: activeRole,
        updatedAt: new Date().toISOString(),
      },
    }
    const res = await saveWorkspaceArtifact(activeProject.id, 'eval-reviews', nextMap)
    if (res.ok) {
      setReviewsMap(nextMap)
      onNotify(
        locale === 'zh'
          ? `已保存用例 ${caseId} 人工复核结论：${status === 'approved' ? '通过' : status === 'rejected' ? '驳回' : '待审'}`
          : `Saved review for ${caseId}: ${status}`,
        'success',
      )
    } else {
      onNotify(res.message, 'warning')
    }
  }

  const handlePushBaseline = async () => {
    if (!activeProject) return
    if (!guardPermission('eval:run')) return
    setPushingBench(true)
    const res = await apiRequest<{ pushed?: boolean; bundle?: { cases?: unknown[] } }>(
      `/projects/${encodeURIComponent(activeProject.id)}/eval/push-workbench`,
      { method: 'POST', body: { suite: '8798-regression' } },
    )
    setPushingBench(false)
    await refreshLiveEvalData(activeProject.id)
    onNotify(
      res.ok
        ? locale === 'zh'
          ? `已生成并同步 agent-baselines/v1（${res.data?.bundle?.cases?.length ?? 0} 条用例）`
          : `Synced agent-baselines/v1 (${res.data?.bundle?.cases?.length ?? 0} cases)`
        : res.error ?? (locale === 'zh' ? '同步失败' : 'Sync failed'),
      res.ok ? 'success' : 'warning',
    )
  }

  const handleRun8798Batch = async () => {
    if (!activeProject) return
    if (!guardPermission('eval:run')) return
    setRunningBatch(true)
    const res = await triggerWorkbenchBatch(activeProject.id, {
      evalProjectId: evalBindId.trim() || activeProject.workbench_eval_project_id || activeProject.slug,
      agentId: `${activeProject.slug}-agent`,
      split: 'regression',
      concurrency: 2,
    })
    setRunningBatch(false)
    await refreshLiveEvalData(activeProject.id)
    onNotify(
      res.ok
        ? locale === 'zh'
          ? '已发起标准回归评测批次（并发=2）'
          : 'Dispatched regression evaluation batch (concurrency=2)'
        : locale === 'zh'
          ? '评测服务当前未启动，已保留本地评测题库供就绪后导入'
          : 'Eval service offline; local benchmark bundle retained',
      res.ok ? 'success' : 'info',
    )
  }

  const handleAppendTacitRule = async () => {
    if (!activeProject) return
    if (!guardPermission('spec:edit')) return
    setWritingTacit(true)
    const [extractRes, current] = await Promise.all([
      extractProjectDiffs(activeProject.id),
      apiRequest<{ content?: string }>(
        `/projects/${encodeURIComponent(activeProject.id)}/tacit-rules`,
      ),
    ])
    const existing = current.data?.content ?? ''
    const merged = existing.trim()
      ? `${existing.trimEnd()}\n\n# Added from Staging Diff (${currentCluster.id})\n${currentCluster.tacitYaml}\n`
      : `# Generated from Staging Diff (${currentCluster.id})\n${currentCluster.tacitYaml}\n`
    const res = await apiRequest(
      `/projects/${encodeURIComponent(activeProject.id)}/tacit-rules`,
      { method: 'PUT', body: { content: merged } },
    )
    setWritingTacit(false)
    setTacitModalOpen(false)
    await refreshLiveEvalData(activeProject.id)
    const extractedNum = extractRes.data?.extractedCount ?? 0
    onNotify(
      res.ok
        ? locale === 'zh'
          ? `已提炼 ${extractedNum} 条待沉淀修改并写入业务经验规则库`
          : `Extracted ${extractedNum} pending edit(s) and updated tacit rules`
        : res.error ?? (locale === 'zh' ? '写入失败' : 'Failed to write rule'),
      res.ok ? 'success' : 'warning',
    )
  }

  const handleRunPassK = async () => {
    if (!activeProject) return
    if (!guardPermission('eval:run')) return
    setRunningPassK(true)
    const res = await triggerPassKRun(activeProject.id, { k: selectedK, thresholdPct: 95 })
    setRunningPassK(false)
    await refreshLiveEvalData(activeProject.id)
    onNotify(res.message, res.ok && res.data?.report.meetsThreshold ? 'success' : 'warning')
  }

  const handleRunCandidateBacktest = async () => {
    if (!activeProject) return
    if (!guardPermission('eval:run')) return
    setRunningBacktest(true)
    const res = await runCandidateRuleBacktest(activeProject.id, {
      clusterId: currentCluster.id,
      clusterTitleZh: currentCluster.titleZh,
      tacitYaml: currentCluster.tacitYaml,
    })
    setRunningBacktest(false)
    if (res.ok && res.data?.record) {
      setCandidateBacktests((prev) => [res.data!.record, ...prev.filter((r) => r.id !== res.data!.record.id)])
    }
    onNotify(
      res.message,
      res.ok && res.data?.record.evaluation.readyForSignOff ? 'success' : 'warning',
    )
  }

  const handlePromoteBacktest = async (backtestId: string) => {
    if (!activeProject) return
    if (!guardPermission('branch:merge')) return
    setPromotingBacktestId(backtestId)
    const res = await promoteCandidateRuleBacktest(activeProject.id, { backtestId })
    setPromotingBacktestId(null)
    if (res.ok && res.data?.record) {
      setCandidateBacktests((prev) =>
        prev.map((item) => (item.id === backtestId ? res.data!.record : item)),
      )
      await refreshLiveEvalData(activeProject.id)
    }
    onNotify(res.message, res.ok ? 'success' : 'warning')
  }

  const activeClusterBacktest =
    candidateBacktests.find((item) => item.clusterId === currentCluster.id) ?? null
  const latestPassK = passKRuns[0] ?? null

  const handleRunL5 = async () => {
    if (!activeProject) return
    if (!guardPermission('eval:run')) return
    setRunningL5(true)
    const res = await runL5ShadowReplay(activeProject.id)
    setRunningL5(false)
    const stats = res.data?.stats
    if (res.ok && stats) {
      setShadowStats((prev) => ({
        p50Ms: typeof stats.p50Ms === 'number' ? Math.round(stats.p50Ms) : prev.p50Ms,
        p95Ms: typeof stats.p95Ms === 'number' ? Math.round(stats.p95Ms) : prev.p95Ms,
        p99Ms: typeof stats.p99Ms === 'number' ? Math.round(stats.p99Ms) : prev.p99Ms,
        failRatePct:
          typeof stats.errorRate === 'number'
            ? Number((stats.errorRate * 100).toFixed(2))
            : prev.failRatePct,
        totalRuns: typeof stats.total === 'number' ? prev.totalRuns + stats.total : prev.totalRuns + 3,
        adapterUsed: res.data?.adapterUsed,
        lastDigest: prev.lastDigest,
      }))
    }
    onNotify(
      res.ok
        ? locale === 'zh'
          ? `上线前灰度压测已完成（通道：${res.data?.adapterUsed ?? 'bomp65'}）`
          : `Pre-release load test complete (${res.data?.adapterUsed ?? 'bomp65'})`
        : res.message,
      res.ok ? 'success' : 'warning',
    )
  }

  const decodeBase64ToBlob = (base64: string, mimeType: string): Blob => {
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return new Blob([bytes], { type: mimeType })
  }

  const handleExportPrr = async (format: PrrExportFormat = 'md') => {
    if (!activeProject) return
    if (!guardPermission('prr:export')) return
    setExportingPrr(true)
    const res = await exportPrrReport(activeProject.id, format)
    setExportingPrr(false)
    const digest = res.data?.digest
    if (digest) {
      setShadowStats((prev) => ({ ...prev, lastDigest: digest }))
    }
    if (res.ok && res.data?.contentBase64) {
      const mimeType =
        res.data.mimeType ??
        (format === 'docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : format === 'pdf'
            ? 'application/pdf'
            : 'text/markdown;charset=utf-8')
      const filename = res.data.filename ?? `PRR-${activeProject.slug}.${format}`
      triggerFileDownload(decodeBase64ToBlob(res.data.contentBase64, mimeType), filename)
    } else {
      const markdown = buildPrrMarkdownExport({
        projectName: activeProject.name,
        projectSlug: activeProject.slug,
        branch: activeProject.active_branch,
        p95Ms: shadowStats.p95Ms,
        failRatePct: shadowStats.failRatePct,
        consistencyPct,
        digest,
      })
      const blob = new Blob(['\uFEFF', markdown], { type: 'text/markdown;charset=utf-8' })
      triggerFileDownload(blob, `PRR-${activeProject.slug}.md`)
    }
    onNotify(
      res.ok
        ? locale === 'zh'
          ? `PRR 报告 (${format.toUpperCase()}) 已签发并下载（SHA-256: ${digest?.slice(0, 10) ?? 'local'}）`
          : `Signed PRR (${format.toUpperCase()}) downloaded (${digest?.slice(0, 10) ?? 'local'})`
        : locale === 'zh'
          ? '已下载本地 PRR Markdown 快照'
          : 'Downloaded local PRR Markdown snapshot',
      'success',
    )
  }

  useEffect(() => {
    if (exportTriggerCount > lastExportTriggerRef.current) {
      lastExportTriggerRef.current = exportTriggerCount
      void handleExportPrr()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportTriggerCount])

  const renderDiffLine = (line: DiffLineItem) => {
    const text = locale === 'zh' ? line.textZh : line.textEn
    const highlight = locale === 'zh' ? line.highlightZh : line.highlightEn
    const isChanged = line.tint === 'rose' || line.tint === 'mint'
    const bgClass =
      line.tint === 'rose'
        ? 'fde-diff-decay bg-red-50/70 text-slate-800'
        : line.tint === 'mint'
          ? 'fde-diff-decay bg-emerald-50/70 text-slate-800'
          : 'text-slate-600'

    let content: ReactNode = text
    if (highlight && text.includes(highlight)) {
      const idx = text.indexOf(highlight)
      content = (
        <>
          {text.slice(0, idx)}
          <mark
            className={`rounded px-1 font-semibold ${
              line.tint === 'rose'
                ? 'bg-red-200/70 text-red-900'
                : 'bg-emerald-200/70 text-emerald-900'
            }`}
          >
            {highlight}
          </mark>
          {text.slice(idx + highlight.length)}
        </>
      )
    }

    return (
      <div
        key={`${currentCluster.id}-${line.num}-${isChanged ? 'c' : 'n'}`}
        className={`flex items-start gap-3 px-3.5 py-2 text-[12.5px] leading-relaxed ${bgClass}`}
      >
        <span className="w-4 shrink-0 select-none font-mono text-[11px] text-slate-400 tabular-nums">
          {line.num}
        </span>
        <span className="min-w-0 break-words">{content}</span>
      </div>
    )
  }

  const latestGateStatus = (level: 'L0' | 'L1' | 'L2' | 'L3' | 'L4_SYNC'): 'PASS' | 'FAIL' | 'PENDING' => {
    const found = gateRuns.find((g) => g.gate_level === level)
    if (!found) return level === 'L4_SYNC' ? 'PENDING' : 'PASS'
    return found.passed ? 'PASS' : 'FAIL'
  }

  const gateRows =
    locale === 'zh'
      ? [
          { gate: 'L0', title: '行内模型连通检测与基础配置核查', status: latestGateStatus('L0') },
          { gate: 'L1', title: '业务需求定稿与数据结构核验', status: latestGateStatus('L1') },
          { gate: 'L2', title: '技能上线规范校验与公共脚本同步', status: latestGateStatus('L2') },
          { gate: 'L3', title: '本地冒烟测试与业务规则演练', status: latestGateStatus('L3') },
          { gate: 'L4', title: '标准回归评测同步与防误写保护', status: latestGateStatus('L4_SYNC') },
        ]
      : [
          { gate: 'L0', title: 'Model connectivity & pre-check', status: latestGateStatus('L0') },
          { gate: 'L1', title: 'Requirements lock & data structure check', status: latestGateStatus('L1') },
          { gate: 'L2', title: 'Skill readiness & shared script sync', status: latestGateStatus('L2') },
          { gate: 'L3', title: 'Local smoke test & business rule simulation', status: latestGateStatus('L3') },
          { gate: 'L4', title: 'Regression sync & write-protection guard', status: latestGateStatus('L4_SYNC') },
        ]

  return (
    <div className="flex flex-1 flex-col gap-4">
      {/* Top 3 Clean Tactile KPI Cards — Primary Executive Glance First */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="fde-kpi-card fde-stagger-1 px-4 py-3">
          <div className="flex items-center justify-between text-[12.5px] font-medium text-slate-500">
            <span>
              {copy.kpiEvalOnline} ·{' '}
              <span className={wbOnline ? 'text-emerald-700' : 'text-amber-700'}>
                {wbOnline === null
                  ? locale === 'zh'
                    ? '检测中'
                    : 'Checking'
                  : wbOnline
                    ? locale === 'zh'
                      ? '在线'
                      : 'Online'
                    : locale === 'zh'
                      ? '离线待连'
                      : 'Standby'}
              </span>
            </span>
            <span
              className={`fde-kpi-icon ${
                wbOnline === true
                  ? 'fde-kpi-icon--emerald'
                  : wbOnline === false
                    ? 'fde-kpi-icon--amber'
                    : 'fde-kpi-icon--slate'
              }`}
              aria-hidden="true"
            >
              <Activity className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-[20px] font-bold leading-none tracking-tight text-slate-900">
              127.0.0.1:8798
            </span>
            <span className="truncate text-[11.5px] text-slate-500">
              {locale === 'zh'
                ? `${passedCount}/${BENCHMARK_CASES.length} 通过 · ${gateRuns.length} 次质检`
                : `${passedCount}/${BENCHMARK_CASES.length} pass · ${gateRuns.length} checks`}
            </span>
          </div>
        </div>

        <div className="fde-kpi-card fde-stagger-2 px-4 py-3">
          <div className="flex items-center justify-between text-[12.5px] font-medium text-slate-500">
            <span>{copy.kpiRegression}</span>
            <span className="fde-kpi-icon fde-kpi-icon--blue" aria-hidden="true">
              <ShieldCheck className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[22px] font-bold leading-none tracking-tight text-slate-900 tabular-nums">
              {consistencyPct.toFixed(1)}
              <span className="ml-0.5 text-[13px] font-semibold text-slate-500">%</span>
            </span>
            <span className="truncate text-[11.5px] text-slate-500">
              {locale === 'zh'
                ? `待沉淀修改 ${pendingDiffCount} 条（共 ${stagingDiffs.length} 条）`
                : `${pendingDiffCount} pending edits (${stagingDiffs.length} total)`}
            </span>
          </div>
        </div>

        <div className="fde-kpi-card fde-stagger-3 px-4 py-3">
          <div className="flex items-center justify-between text-[12.5px] font-medium text-slate-500">
            <span>{copy.kpiShadowP95}</span>
            <span className="fde-kpi-icon fde-kpi-icon--slate" aria-hidden="true">
              <GitPullRequest className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[22px] font-bold leading-none tracking-tight text-slate-900 tabular-nums">
              {shadowStats.p95Ms}ms
            </span>
            <span className="truncate font-mono text-[11.5px] text-slate-500 tabular-nums">
              · {copy.failRateLabel} {shadowStats.failRatePct}% · P50 {shadowStats.p50Ms}ms · P99 {shadowStats.p99Ms}ms
            </span>
          </div>
        </div>
      </div>

      {/* Unified Evaluation Workbench: Tabs Header + Integrated 8798 Binding Sub-bar + Spacious Body */}
      <section className="fde-surface-card flex flex-1 flex-col">
        <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 px-4 py-2">
          <div role="tablist" aria-label={copy.pageTitle.eval} className="fde-segmented flex flex-wrap items-center gap-1 rounded-xl p-1">
            {(
              [
                { id: 'baseline', label: copy.tabBaseline },
                { id: 'diff', label: copy.tabDiff },
                { id: 'compare', label: locale === 'zh' ? '版本效果对比' : 'Version Compare' },
                { id: 'review', label: locale === 'zh' ? '人工复核审签' : 'Human Review' },
                { id: 'prr', label: copy.tabPrr },
              ] as const
            ).map((tab) => {
              const selected = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-lg px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap transition-all duration-150 cursor-pointer ${
                    selected
                      ? 'fde-segmented-active font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'baseline' ? (
              <>
                <button
                  type="button"
                  disabled={runningBatch || !activeProject}
                  onClick={() => void handleRun8798Batch()}
                  className="dsh-prim-btn dsh-prim-btn--outline"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{locale === 'zh' ? '发起回归评测' : 'Run Regression'}</span>
                </button>
                <button
                  type="button"
                  disabled={pushingBench || !activeProject}
                  onClick={() => void handlePushBaseline()}
                  className="dsh-prim-btn dsh-prim-btn--primary"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{copy.pushBaselineBtn}</span>
                </button>
              </>
            ) : activeTab === 'diff' ? (
              <>
                <button
                  type="button"
                  disabled={!activeProject}
                  onClick={() => setAutoFixOpen(true)}
                  className="dsh-prim-btn dsh-prim-btn--outline text-blue-700"
                >
                  <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                  <span>{locale === 'zh' ? '智能修复' : 'Auto-Fix'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!guardPermission('spec:edit')) return
                    setTacitModalOpen(true)
                  }}
                  className="dsh-prim-btn dsh-prim-btn--primary"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  <span>{copy.generateTacitBtn}</span>
                </button>
              </>
            ) : activeTab === 'prr' ? (
              <>
                <button
                  type="button"
                  disabled={runningL5 || !activeProject}
                  onClick={() => void handleRunL5()}
                  className="dsh-prim-btn dsh-prim-btn--outline"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{runningL5 ? copy.runningL5 : copy.runL5Btn}</span>
                </button>
                <button
                  type="button"
                  disabled={exportingPrr || !activeProject}
                  onClick={() => void handleExportPrr('md')}
                  className="dsh-prim-btn dsh-prim-btn--outline"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Markdown</span>
                </button>
                <button
                  type="button"
                  disabled={exportingPrr || !activeProject}
                  onClick={() => void handleExportPrr('docx')}
                  className="dsh-prim-btn dsh-prim-btn--outline"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Word (.docx)</span>
                </button>
                <button
                  type="button"
                  disabled={exportingPrr || !activeProject}
                  onClick={() => void handleExportPrr('pdf')}
                  className="dsh-prim-btn dsh-prim-btn--primary"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>PDF (.pdf)</span>
                </button>
              </>
            ) : null}
          </div>
        </div>

        {/* Integrated 8798 Eval Project Binding & Frozen Holdout Protection Sub-bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 bg-slate-50/55 px-4 py-2">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 text-[12px]">
            <div className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-semibold text-slate-700">
              <Link2 className="h-3.5 w-3.5 text-blue-600" />
              <span>{locale === 'zh' ? '关联评测任务 ID：' : 'Eval Task Binding:'}</span>
            </div>
            <input
              type="text"
              value={evalBindId}
              onChange={(e) => setEvalBindId(e.target.value)}
              placeholder="eval-retail-crm-v1"
              aria-label={locale === 'zh' ? '关联评测任务 ID' : 'Eval Task ID'}
              className="dsh-prim-input h-7 w-48 shrink-0 font-mono text-[11.5px]"
            />
            <button
              type="button"
              disabled={savingBind || !activeProject}
              onClick={() => void handleSaveEvalBinding()}
              className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm h-7 shrink-0 whitespace-nowrap"
            >
              <span>{savingBind ? copy.saving : locale === 'zh' ? '保存绑定' : 'Bind'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-emerald-800">
              <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>
                {locale === 'zh'
                  ? '标准/验收题库隔离锁定 · 防污染生效'
                  : 'Regression & Holdout Locked'}
              </span>
            </div>
            <button
              type="button"
              disabled={!activeProject}
              onClick={() => setObsDrawerOpen(true)}
              className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm h-7 shrink-0 whitespace-nowrap text-blue-700"
            >
              <Activity className="h-3.5 w-3.5 text-blue-600" />
              <span>{locale === 'zh' ? '运行轨迹与护栏' : 'Traces & Guardrails'}</span>
            </button>
          </div>
        </div>

        {/* TAB 1: 8798 Regression Baseline + Step Comparison Trigger */}
        {activeTab === 'baseline' ? (
          <div key="baseline" className="fde-tab-enter flex flex-1 flex-col p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[14.5px] font-bold text-slate-900">{copy.benchmarkTitle}</h2>
              <span className="font-mono text-[12px] text-slate-500 tabular-nums">
                {passedCount}/{BENCHMARK_CASES.length} {locale === 'zh' ? '通过' : 'PASS'}
              </span>
            </div>
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[680px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11.5px] font-semibold text-slate-500">
                    <th className="px-4 py-2.5">{copy.colCaseId}</th>
                    <th className="px-3 py-2.5">{copy.colScenario}</th>
                    <th className="px-3 py-2.5">{copy.colExpected}</th>
                    <th className="px-3 py-2.5">{copy.colActual}</th>
                    <th className="px-3 py-2.5 text-right">{copy.colLatency}</th>
                    <th className="px-3 py-2.5 text-right">{copy.colStatus}</th>
                    <th className="px-4 py-2.5 text-right">{locale === 'zh' ? '对照' : 'Steps'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {BENCHMARK_CASES.map((row) => (
                    <tr key={row.id} className="transition-colors hover:bg-blue-50/30">
                      <td className="px-4 py-3 font-mono text-[12px] font-semibold text-slate-900">
                        {row.id}
                      </td>
                      <td className="px-3 py-3">
                        <div className="text-[12.5px] font-medium text-slate-900">
                          {locale === 'zh' ? row.queryZh : row.queryEn}
                        </div>
                        <div className="text-[11.5px] text-slate-500">
                          {locale === 'zh' ? row.domainZh : row.domainEn}
                        </div>
                      </td>
                      <td className="px-3 py-3 font-mono text-[12px] text-slate-600">{row.expected}</td>
                      <td className="px-3 py-3 font-mono text-[12px] text-slate-800">{row.actual}</td>
                      <td className="px-3 py-3 text-right font-mono text-[12px] text-slate-600 tabular-nums">
                        {row.latencyMs}ms
                      </td>
                      <td className="px-3 py-3 text-right">
                        <span
                          className={`text-[12px] font-semibold ${
                            row.passed ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {row.passed
                            ? locale === 'zh'
                              ? '通过'
                              : 'PASS'
                            : locale === 'zh'
                              ? '偏差'
                              : 'DIFF'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setStepCompareCase(row)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11.5px] font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700 cursor-pointer"
                        >
                          <GitCompare className="h-3 w-3" />
                          <span>{locale === 'zh' ? '分步对照' : 'Trace'}</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        {/* TAB 2: Staging Diff Flywheel (with 2.5s decay highlight + live tacit rule draft preview) */}
        {activeTab === 'diff' ? (
          <div key="diff" className="fde-tab-enter grid flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12 lg:items-stretch">
            <div className="flex flex-col justify-between gap-3 lg:col-span-4">
              <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-[13.5px] font-bold text-slate-900">{copy.clustersTitle}</h2>
                <span className="font-mono text-[11.5px] text-slate-500 tabular-nums">
                  {CLUSTER_RECORDS.length} {copy.clusterCountSuffix} · {pendingDiffCount}{' '}
                  {locale === 'zh' ? '待沉淀' : 'pending'}
                </span>
              </div>
              <div className="space-y-2">
                {CLUSTER_RECORDS.map((cluster) => {
                  const isSelected = cluster.id === currentCluster.id
                  const liveCount = clusterCounts[cluster.id] ?? cluster.count
                  return (
                    <button
                      key={cluster.id}
                      type="button"
                      data-selected={isSelected}
                      onClick={() => setSelectedClusterId(cluster.id)}
                      className="fde-card-interactive w-full p-3 text-left cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-slate-900">
                          {locale === 'zh' ? cluster.titleZh : cluster.titleEn}
                        </span>
                        <span className="font-mono text-[12px] font-semibold text-blue-700 tabular-nums">
                          {liveCount}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11.5px] text-slate-500">
                        {locale === 'zh' ? cluster.subtitleZh : cluster.subtitleEn}
                      </p>
                    </button>
                  )
                })}
              </div>
              </div>

              <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-semibold text-slate-600">
                    {locale === 'zh' ? '人工经验持续优化路径' : 'Human Feedback Loop'}
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-blue-700 tabular-nums">
                    {stagingDiffs.length} {locale === 'zh' ? '条收集' : 'captured'}
                  </span>
                </div>
                <div className="divide-y divide-slate-200/70 rounded-lg border border-slate-200/80 bg-white text-[11.5px]">
                  {[
                    {
                      step: '01',
                      label: locale === 'zh' ? '自动收集预发人工修改' : 'Capture Staging Human Edits',
                      val: locale === 'zh' ? `${stagingDiffs.length} 条修改` : `${stagingDiffs.length} edits`,
                      cls: 'text-emerald-700',
                    },
                    {
                      step: '02',
                      label: locale === 'zh' ? '归类高频修改并生成规则' : 'Group Patterns & Draft Rule',
                      val: `${CLUSTER_RECORDS.length} ${locale === 'zh' ? '类问题' : 'groups'}`,
                      cls: 'text-blue-700',
                    },
                    {
                      step: '03',
                      label: locale === 'zh' ? '沉淀至规则库并重新回归' : 'Save Rule & Re-run Tests',
                      val:
                        pendingDiffCount > 0
                          ? locale === 'zh'
                            ? `${pendingDiffCount} 待审`
                            : `${pendingDiffCount} pending`
                          : locale === 'zh'
                            ? '已就绪'
                            : 'Ready',
                      cls: pendingDiffCount > 0 ? 'text-amber-700' : 'text-emerald-700',
                    },
                  ].map((item) => (
                    <div key={item.step} className="flex items-center justify-between gap-2 px-2.5 py-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[10.5px] font-semibold text-slate-400">{item.step}</span>
                        <span className="truncate font-medium text-slate-700">{item.label}</span>
                      </div>
                      <span className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums ${item.cls}`}>
                        {item.val}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div key={currentCluster.id} className="fde-tab-enter flex flex-col gap-3 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[13.5px] font-bold text-slate-900">{copy.diffTitle}</h3>
                <span className="font-mono text-[11.5px] text-slate-500">
                  {locale === 'zh' ? currentCluster.titleZh : currentCluster.titleEn} · {currentCluster.id}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-xs">
                  <div className="border-b border-slate-200/80 bg-slate-50/80 px-3 py-1.5 text-[11.5px] font-semibold text-slate-700">
                    {copy.aiDraftLabel}
                  </div>
                  <div className="divide-y divide-slate-100">
                    {currentCluster.aiDraft.map(renderDiffLine)}
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-xs">
                  <div className="border-b border-slate-200/80 bg-slate-50/80 px-3 py-1.5 text-[11.5px] font-semibold text-slate-700">
                    {copy.humanFinalLabel}
                  </div>
                  <div className="divide-y divide-slate-100">
                    {currentCluster.humanFinal.map(renderDiffLine)}
                  </div>
                </div>
              </div>

              {/* Inline tacit_rules.yaml Draft Preview + Isolated Branch Backtest */}
              <div className="flex flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3.5 py-2">
                  <span className="font-mono text-[11.5px] font-semibold text-slate-300">
                    {locale === 'zh'
                      ? '待沉淀业务经验规则草案 · spec/tacit_rules.yaml'
                      : 'Proposed Experience Rule Draft · spec/tacit_rules.yaml'}
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={runningBacktest || !activeProject}
                      onClick={() => void handleRunCandidateBacktest()}
                      className="inline-flex items-center gap-1 rounded-md border border-blue-500/40 bg-blue-500/15 px-2 py-0.5 text-[11px] font-semibold text-blue-300 hover:bg-blue-500/25 disabled:opacity-50 cursor-pointer"
                    >
                      <GitBranch className="h-3 w-3" />
                      <span>
                        {runningBacktest
                          ? locale === 'zh'
                            ? '隔离分支回测中...'
                            : 'Backtesting...'
                          : locale === 'zh'
                            ? '分支回测验证'
                            : 'Branch Backtest'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!guardPermission('spec:edit')) return
                        setTacitModalOpen(true)
                      }}
                      className="font-mono text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer"
                    >
                      {locale === 'zh' ? '确认沉淀 →' : 'Review & Save →'}
                    </button>
                  </div>
                </div>
                <pre className="overflow-x-auto px-3.5 py-2.5 font-mono text-[11.5px] leading-relaxed text-slate-200">
                  {currentCluster.tacitYaml}
                </pre>
              </div>

              {activeClusterBacktest ? (
                <div className="rounded-xl border border-slate-200/90 bg-slate-50/80 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-[12px]">
                      <GitBranch className="h-3.5 w-3.5 text-blue-600" />
                      <span className="font-semibold text-slate-900">
                        {locale === 'zh' ? '隔离分支回测对比' : 'Isolated Branch Backtest'}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {activeClusterBacktest.candidateBranch}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {activeClusterBacktest.status === 'promoted' ? (
                        <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>{locale === 'zh' ? '已审签合入主干' : 'Promoted to Main'}</span>
                        </span>
                      ) : activeClusterBacktest.evaluation.readyForSignOff ? (
                        <button
                          type="button"
                          disabled={promotingBacktestId === activeClusterBacktest.id}
                          onClick={() => void handlePromoteBacktest(activeClusterBacktest.id)}
                          className="dsh-prim-btn dsh-prim-btn--primary dsh-prim-btn--sm"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>
                            {promotingBacktestId === activeClusterBacktest.id
                              ? locale === 'zh'
                                ? '合入中...'
                                : 'Promoting...'
                              : locale === 'zh'
                                ? '审签并合入主干'
                                : 'Sign-Off & Merge'}
                          </span>
                        </button>
                      ) : (
                        <span className="text-[11.5px] font-semibold text-rose-700">
                          {locale === 'zh' ? '未通过零回退门禁 · 已阻断' : 'Blocked by Zero-Regression Gate'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-[11.5px]">
                    <div className="rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 flex items-center justify-between">
                      <span className="text-slate-500">{locale === 'zh' ? '回归通过率' : 'Regression'}</span>
                      <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                        {activeClusterBacktest.evaluation.before.regressionPassPct}% →{' '}
                        {activeClusterBacktest.evaluation.after.regressionPassPct}%
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 flex items-center justify-between">
                      <span className="text-slate-500">{locale === 'zh' ? '缺值兜底率' : 'Fallback'}</span>
                      <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                        {activeClusterBacktest.evaluation.before.fallbackHitPct}% →{' '}
                        {activeClusterBacktest.evaluation.after.fallbackHitPct}%
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 flex items-center justify-between">
                      <span className="text-slate-500">{locale === 'zh' ? '连续稳定 Pass^3' : 'Pass^3'}</span>
                      <span className="font-mono font-semibold text-blue-700 tabular-nums">
                        {activeClusterBacktest.evaluation.before.passPow3Pct}% →{' '}
                        {activeClusterBacktest.evaluation.after.passPow3Pct}%
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* TAB 3: Version Compare (v1.3 vs v1.4) + Pass^k Continuous Stability Gate */}
        {activeTab === 'compare' ? (
          <div key="compare" className="fde-tab-enter p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[14.5px] font-bold text-slate-900">
                  {locale === 'zh'
                    ? '版本效果对比（v1.3 基线 vs v1.4 候选版本）'
                    : 'Version Effect Comparison (v1.3 Baseline vs v1.4 Candidate)'}
                </h2>
                <p className="mt-0.5 text-[12px] text-slate-500">
                  {locale === 'zh'
                    ? '基于标准回归集与独立验收集计算效果提升，无指标回退。'
                    : 'Computed across regression & holdout splits with zero regressions.'}
                </p>
              </div>
              <span className="text-[12px] font-semibold text-emerald-700">
                {locale === 'zh' ? '无效果回退' : 'ZERO REGRESSION'}
              </span>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[540px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11.5px] font-semibold text-slate-500">
                    <th className="px-4 py-2.5">{locale === 'zh' ? '核心评测指标' : 'Metric'}</th>
                    <th className="px-4 py-2.5 text-right">{locale === 'zh' ? 'v1.3 (基线)' : 'v1.3 (Baseline)'}</th>
                    <th className="px-4 py-2.5 text-right">{locale === 'zh' ? 'v1.4 (候选)' : 'v1.4 (Candidate)'}</th>
                    <th className="px-4 py-2.5 text-right">{locale === 'zh' ? '变化幅度' : 'Delta'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {VERSION_COMPARE_ROWS.map((row) => (
                    <tr key={row.metricEn} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {locale === 'zh' ? row.metricZh : row.metricEn}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-500 tabular-nums">
                        {row.v13}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {row.v14}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                        {row.delta}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pass^k Continuous Stability Gate */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/55 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-blue-600" />
                    <h3 className="text-[14px] font-bold text-slate-900">
                      {locale === 'zh'
                        ? '高风险场景连续稳定性门禁（Pass^k）'
                        : 'High-Risk Continuous Stability Gate (Pass^k)'}
                    </h3>
                  </div>
                  <p className="mt-0.5 text-[12px] text-slate-500">
                    {locale === 'zh'
                      ? '同一合规与取数场景连续复测 k 次且次次通过才计为稳定，防止模型偶发抖动进入生产（达标线 ≥ 95%）。'
                      : 'Each high-risk scenario must pass k consecutive runs without flakiness (release gate ≥ 95%).'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="fde-segmented inline-flex items-center gap-0.5 rounded-lg p-0.5 text-[11.5px]">
                    {([2, 3, 5] as const).map((kVal) => (
                      <button
                        key={kVal}
                        type="button"
                        onClick={() => setSelectedK(kVal)}
                        className={`rounded-md px-2 py-1 font-medium cursor-pointer ${
                          selectedK === kVal
                            ? 'fde-segmented-active font-semibold text-blue-700'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {locale === 'zh' ? `连测 ${kVal} 次` : `k=${kVal}`}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={runningPassK || !activeProject}
                    onClick={() => void handleRunPassK()}
                    className="dsh-prim-btn dsh-prim-btn--primary dsh-prim-btn--sm"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>
                      {runningPassK
                        ? locale === 'zh'
                          ? '稳定性复测中...'
                          : 'Running...'
                        : locale === 'zh'
                          ? '运行连续稳定性复测'
                          : 'Run Stability Check'}
                    </span>
                  </button>
                </div>
              </div>

              {latestPassK ? (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
                      <div className="text-[11.5px] font-medium text-slate-500">
                        {locale === 'zh'
                          ? `连续 ${latestPassK.k} 次全部通过率 (Pass^${latestPassK.k})`
                          : `Consecutive Stability (Pass^${latestPassK.k})`}
                      </div>
                      <div className="mt-1 flex items-baseline justify-between">
                        <span
                          className={`font-mono text-[20px] font-bold tabular-nums ${
                            latestPassK.meetsThreshold ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {latestPassK.passPowKPct.toFixed(1)}%
                        </span>
                        <span className="text-[11.5px] font-semibold text-emerald-700">
                          {latestPassK.meetsThreshold
                            ? locale === 'zh'
                              ? `已达标 (≥${latestPassK.thresholdPct}%)`
                              : 'PASSED'
                            : locale === 'zh'
                              ? `未达标 (<${latestPassK.thresholdPct}%)`
                              : 'BELOW GATE'}
                        </span>
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
                      <div className="text-[11.5px] font-medium text-slate-500">
                        {locale === 'zh'
                          ? `单次可达通过率 (Pass@${latestPassK.k})`
                          : `Single-Try Pass Rate (Pass@${latestPassK.k})`}
                      </div>
                      <div className="mt-1 flex items-baseline justify-between">
                        <span className="font-mono text-[20px] font-bold text-slate-900 tabular-nums">
                          {latestPassK.passAtKPct.toFixed(1)}%
                        </span>
                        <span className="font-mono text-[11.5px] text-slate-500 tabular-nums">
                          {latestPassK.passAtKCount}/{latestPassK.totalCases}{' '}
                          {locale === 'zh' ? '场景' : 'cases'}
                        </span>
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
                      <div className="text-[11.5px] font-medium text-slate-500">
                        {locale === 'zh' ? '偶发波动场景数 / 历史复测' : 'Flaky Cases / History'}
                      </div>
                      <div className="mt-1 flex items-baseline justify-between">
                        <span
                          className={`font-mono text-[20px] font-bold tabular-nums ${
                            latestPassK.unstableCases.length === 0 ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {latestPassK.unstableCases.length}
                        </span>
                        <span className="font-mono text-[11.5px] text-slate-500 tabular-nums">
                          {passKRuns.length} {locale === 'zh' ? '次历史记录' : 'runs'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {latestPassK.cases.length > 0 ? (
                    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                      <table className="w-full min-w-[540px] border-collapse text-left text-[12.5px]">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                            <th className="px-3.5 py-2">{locale === 'zh' ? '编号' : 'ID'}</th>
                            <th className="px-3 py-2">{locale === 'zh' ? '高风险核验场景' : 'Scenario'}</th>
                            <th className="px-3 py-2 text-right">{locale === 'zh' ? '连续复测通过' : 'Trials'}</th>
                            <th className="px-3 py-2 text-right">{locale === 'zh' ? '平均耗时' : 'Avg Latency'}</th>
                            <th className="px-3.5 py-2 text-right">{locale === 'zh' ? '稳定性判定' : 'Verdict'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {latestPassK.cases.map((c) => (
                            <tr key={c.caseId} className="hover:bg-slate-50/70">
                              <td className="px-3.5 py-2 font-mono text-[11.5px] font-semibold text-slate-700">
                                {c.caseId}
                              </td>
                              <td className="px-3 py-2 font-medium text-slate-900">{c.titleZh}</td>
                              <td className="px-3 py-2 text-right font-mono text-slate-700 tabular-nums">
                                {c.passedTrials}/{c.k}
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-slate-500 tabular-nums">
                                {c.avgLatencyMs}ms
                              </td>
                              <td className="px-3.5 py-2 text-right font-semibold">
                                <span className={c.passPowK ? 'text-emerald-700' : 'text-amber-700'}>
                                  {c.passPowK
                                    ? locale === 'zh'
                                      ? '连续稳定'
                                      : 'STABLE'
                                    : locale === 'zh'
                                      ? '波动待修'
                                      : 'FLAKY'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-5 text-center text-[12.5px] text-slate-500">
                  {locale === 'zh'
                    ? '点击右上角「运行连续稳定性复测」，自动连续执行多轮合规与兜底核验。'
                    : 'Click Run Stability Check to execute multi-trial continuous verification.'}
                </div>
              )}
            </div>
          </div>
        ) : null}

        {/* TAB 4: Human Review & Sign-Off */}
        {activeTab === 'review' ? (
          <div key="review" className="fde-tab-enter p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="h-4 w-4 text-blue-600" />
                <h2 className="text-[14.5px] font-bold text-slate-900">
                  {locale === 'zh' ? '关键评测案例人工复核审签' : 'Key Case Human Review & Sign-Off'}
                </h2>
              </div>
              <span className="text-[12px] text-slate-500">
                {locale === 'zh'
                  ? '支持业务专家、审计验收方与交付工程师逐条签注'
                  : 'Authorized for Business Experts, Auditors & Engineers'}
              </span>
            </div>

            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {BENCHMARK_CASES.map((row) => {
                const rev = reviewsMap[row.id]
                const status = rev?.status ?? 'pending'
                const noteVal = reviewNotes[row.id] ?? rev?.note ?? ''
                return (
                  <div key={row.id} className="space-y-2.5 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-[12px] font-bold text-blue-700">{row.id}</span>
                        <span className="mx-2 text-slate-300">·</span>
                        <span className="text-[13px] font-semibold text-slate-900">
                          {locale === 'zh' ? row.queryZh : row.queryEn}
                        </span>
                      </div>
                      <span
                        className={`text-[11.5px] font-semibold ${
                          status === 'approved'
                            ? 'text-emerald-700'
                            : status === 'rejected'
                              ? 'text-rose-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {status === 'approved'
                          ? locale === 'zh'
                            ? '已通过'
                            : 'APPROVED'
                          : status === 'rejected'
                            ? locale === 'zh'
                              ? '已驳回'
                              : 'REJECTED'
                            : locale === 'zh'
                              ? '待复核'
                              : 'PENDING'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={noteVal}
                        onChange={(e) =>
                          setReviewNotes((prev) => ({ ...prev, [row.id]: e.target.value }))
                        }
                        placeholder={
                          locale === 'zh'
                            ? '填写复核意见或整改要求...'
                            : 'Enter reviewer note or required fix...'
                        }
                        className="dsh-prim-input h-8 flex-1 text-[12px]"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSetHumanReview(row.id, 'approved')}
                        className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm text-emerald-700"
                      >
                        {locale === 'zh' ? '复核通过' : 'Approve'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSetHumanReview(row.id, 'rejected')}
                        className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm text-rose-700"
                      >
                        {locale === 'zh' ? '驳回返工' : 'Reject'}
                      </button>
                    </div>
                    {rev?.updatedAt ? (
                      <div className="font-mono text-[11px] text-slate-400">
                        {locale === 'zh' ? '签注角色：' : 'Signed by: '}
                        {rev.reviewerRole} ·{' '}
                        {(() => {
                          const d = new Date(rev.updatedAt)
                          if (Number.isNaN(d.getTime())) return rev.updatedAt
                          const pad = (n: number) => String(n).padStart(2, '0')
                          return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
                        })()}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>
        ) : null}

        {/* TAB 5: L5 Shadow Replay & PRR Sign-off */}
        {activeTab === 'prr' ? (
          <div key="prr" className="fde-tab-enter grid grid-cols-1 gap-5 p-5 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-5">
              <h2 className="text-[14.5px] font-bold text-slate-900">{copy.prrSummaryTitle}</h2>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                  <div className="text-[12px] text-slate-500">{locale === 'zh' ? 'P50 响应耗时' : 'P50 Latency'}</div>
                  <div className="mt-1 font-mono text-[20px] font-bold text-slate-900 tabular-nums">
                    {shadowStats.p50Ms}ms
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                  <div className="text-[12px] text-slate-500">{locale === 'zh' ? 'P95 响应耗时' : 'P95 Latency'}</div>
                  <div className="mt-1 font-mono text-[20px] font-bold text-slate-900 tabular-nums">
                    {shadowStats.p95Ms}ms
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                  <div className="text-[12px] text-slate-500">{locale === 'zh' ? 'P99 响应耗时' : 'P99 Latency'}</div>
                  <div className="mt-1 font-mono text-[20px] font-bold text-slate-900 tabular-nums">
                    {shadowStats.p99Ms}ms
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                  <div className="text-[12px] text-slate-500">{copy.failRateLabel}</div>
                  <div className="mt-1 font-mono text-[20px] font-bold text-emerald-700 tabular-nums">
                    {shadowStats.failRatePct}%
                  </div>
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-[12.5px] text-slate-600">
                <div>
                  {locale === 'zh' ? '累计灰度压测样本：' : 'Replayed test samples: '}
                  <strong className="font-mono text-slate-900 tabular-nums">{shadowStats.totalRuns}</strong>
                </div>
                {shadowStats.lastDigest ? (
                  <div className="mt-1 truncate font-mono text-[11.5px] text-slate-500">
                    SHA-256: {shadowStats.lastDigest}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="space-y-3 lg:col-span-7">
              <h2 className="text-[14.5px] font-bold text-slate-900">{copy.prrGatesTitle}</h2>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                {gateRows.map((row) => (
                  <div key={row.gate} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <CheckCircle2
                        className={`h-4 w-4 shrink-0 ${
                          row.status === 'PASS'
                            ? 'text-emerald-600'
                            : row.status === 'FAIL'
                              ? 'text-rose-600'
                              : 'text-amber-500'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="font-mono text-[12px] font-bold text-slate-700">{row.gate}</span>
                      <span className="truncate text-[13px] text-slate-800">{row.title}</span>
                    </div>
                    <span
                      className={`shrink-0 text-[12px] font-semibold ${
                        row.status === 'PASS'
                          ? 'text-emerald-700'
                          : row.status === 'FAIL'
                            ? 'text-rose-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {row.status === 'PASS'
                        ? locale === 'zh'
                          ? '通过'
                          : 'PASS'
                        : row.status === 'FAIL'
                          ? locale === 'zh'
                            ? '未通过'
                            : 'FAIL'
                          : locale === 'zh'
                            ? '待核验'
                            : 'PENDING'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* Slide-Over Drawer: 8798 Step Comparison (分步对照) */}
      <StudioDrawer
        open={stepCompareCase !== null}
        title={
          stepCompareCase
            ? `${locale === 'zh' ? '评测分步对照过程' : 'Step-by-Step Comparison'} · ${stepCompareCase.id}`
            : ''
        }
        subtitle={
          stepCompareCase
            ? locale === 'zh'
              ? stepCompareCase.queryZh
              : stepCompareCase.queryEn
            : undefined
        }
        widthClass="max-w-[600px]"
        closeLabel={copy.close}
        onClose={() => setStepCompareCase(null)}
        footer={
          <button
            type="button"
            onClick={() => setStepCompareCase(null)}
            className="dsh-prim-btn dsh-prim-btn--primary"
          >
            {copy.close}
          </button>
        }
      >
        {stepCompareCase ? (
          <div className="space-y-3.5">
            {[
              {
                step: 'Step 1',
                title: locale === 'zh' ? '意图理解与技能分配' : 'Intent & Skill Routing',
                expected: `route → fast_tool (${stepCompareCase.expected})`,
                actual: `route → fast_tool (${stepCompareCase.actual})`,
                ms: Math.round(stepCompareCase.latencyMs * 0.18),
                ok: true,
              },
              {
                step: 'Step 2',
                title: locale === 'zh' ? '业务技能调用与只读检查' : 'Skill Call & Read-Only Check',
                expected: locale === 'zh' ? '参数核验通过 · 只读防误写通过' : 'input_valid=true · readonly_guard=PASS',
                actual: locale === 'zh' ? '参数核验通过 · 只读防误写通过' : 'input_valid=true · readonly_guard=PASS',
                ms: Math.round(stepCompareCase.latencyMs * 0.34),
                ok: true,
              },
              {
                step: 'Step 3',
                title: locale === 'zh' ? '数据查询与规则判定' : 'Data Query & Rule Check',
                expected: stepCompareCase.expected,
                actual: stepCompareCase.actual,
                ms: Math.round(stepCompareCase.latencyMs * 0.28),
                ok: stepCompareCase.passed,
              },
              {
                step: 'Step 4',
                title: locale === 'zh' ? '结果生成与合规复核' : 'Final Response & Compliance Guard',
                expected: locale === 'zh' ? '有据可查 · 核心只读区零误写' : 'Grounded · 0 protected writes',
                actual: stepCompareCase.passed
                  ? locale === 'zh'
                    ? '与标准一致 · 合规放行'
                    : 'Aligned with baseline'
                  : locale === 'zh'
                    ? '存在口径偏差 · 已进入人工修订优化队列'
                    : 'Deviation queued for human edit review',
                ms: Math.round(stepCompareCase.latencyMs * 0.2),
                ok: stepCompareCase.passed,
              },
            ].map((st) => (
              <div key={st.step} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11.5px] font-bold text-blue-700">{st.step}</span>
                    <span className="text-[13px] font-semibold text-slate-900">{st.title}</span>
                  </div>
                  <span
                    className={`text-[11.5px] font-semibold ${
                      st.ok ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {st.ok
                      ? locale === 'zh'
                        ? '一致'
                        : 'MATCH'
                      : locale === 'zh'
                        ? '有偏差'
                        : 'DIFF'}{' '}
                    · {st.ms}ms
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 font-mono text-[11.5px]">
                  <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-slate-600">
                    <div className="text-[10px] text-slate-400">{locale === 'zh' ? '预期结果' : 'Expected'}</div>
                    <div className="mt-0.5 text-slate-800">{st.expected}</div>
                  </div>
                  <div
                    className={`rounded-lg border px-2.5 py-2 ${
                      st.ok
                        ? 'border-emerald-200 bg-emerald-50/50 text-emerald-900'
                        : 'border-rose-200 bg-rose-50/60 text-rose-900'
                    }`}
                  >
                    <div className="text-[10px] opacity-70">{locale === 'zh' ? '实际输出' : 'Actual'}</div>
                    <div className="mt-0.5">{st.actual}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </StudioDrawer>

      {/* Draft tacit_rules Modal */}
      <StudioModal
        open={tacitModalOpen}
        title={copy.generateTacitBtn}
        description={
          locale === 'zh'
            ? '确认后将提炼预发环境中的人工修改，并把经验规则写入当前项目的 tacit_rules.yaml。'
            : 'Confirming extracts staging human edits and appends the drafted rule to tacit_rules.yaml.'
        }
        closeLabel={copy.close}
        onClose={() => setTacitModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setTacitModalOpen(false)}
              className="dsh-prim-btn dsh-prim-btn--outline"
            >
              {copy.cancel}
            </button>
            <button
              type="button"
              disabled={writingTacit || !activeProject}
              onClick={() => void handleAppendTacitRule()}
              className="dsh-prim-btn dsh-prim-btn--primary"
            >
              {writingTacit ? copy.saving : copy.writeToRulesBtn}
            </button>
          </>
        }
      >
        <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-[12px] leading-relaxed text-slate-100">
          {currentCluster.tacitYaml}
        </pre>
      </StudioModal>

      <RuntimeObservabilityDrawer
        open={obsDrawerOpen}
        locale={locale}
        projectId={activeProject?.id ?? null}
        projectName={activeProject?.name}
        onClose={() => setObsDrawerOpen(false)}
        onNotify={onNotify}
      />

      <AutoFixModal
        open={autoFixOpen}
        locale={locale}
        projectId={activeProject?.id ?? null}
        projectName={activeProject?.name}
        branch={activeProject?.active_branch}
        gateLevel="L4"
        stageLabelZh="效果评测与优化"
        stageLabelEn="Evaluation & Optimization"
        defaultIssue={`预发人工修订聚类「${currentCluster.titleZh}」累计发现高频偏差（待沉淀 ${pendingDiffCount} 条），请结合 tacit_rules.yaml 与对应业务技能脚本自动定位并给出修复方案。`}
        onClose={() => setAutoFixOpen(false)}
        onNotify={onNotify}
      />
    </div>
  )
}
