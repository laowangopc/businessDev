import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Check, Copy, Eye, FileDown, FileText } from 'lucide-react'
import { Modal } from '../shims/dsh-client-ui-primitives.tsx'
import {
  CATEGORY_SHARE,
  NPL_STATS,
  RISK_ALERTS,
  SCHEDULE,
  WEEKLY_TASKS,
} from '../../packages/client/ui-smart-secretary/src/client/demo-data.ts'
import type { ExpertCard } from '../../packages/client/ui-smart-secretary/src/client/experts/expert-catalog.ts'
import type { LocaleCode } from '../utils/i18n.ts'
import {
  buildBusinessReportMarkdown,
  buildReportFilename,
  type BusinessAnalysisReportData,
  type ReportFdeProject,
  type ReportTaskRecord,
} from '../utils/report-export.ts'
import { renderReportToPdfBlob, triggerFileDownload } from '../utils/report-pdf-browser.ts'

export interface WorkbenchReportBarProps {
  locale: LocaleCode
  activeExpert?: ExpertCard | undefined
  sessionCount: number
  favoriteNames: readonly string[]
  recentNames: readonly string[]
  taskReplies: readonly ReportTaskRecord[]
}

export function WorkbenchReportBar({
  locale,
  activeExpert,
  sessionCount,
  favoriteNames,
  recentNames,
  taskReplies,
}: WorkbenchReportBarProps): ReactNode {
  const isZh = locale === 'zh'
  const [fdeProjects, setFdeProjects] = useState<readonly ReportFdeProject[]>([])
  const [exportingPdf, setExportingPdf] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void fetch('/api/fde/projects')
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { projects?: ReportFdeProject[] } | null) => {
        if (active && Array.isArray(body?.projects)) {
          setFdeProjects(
            body.projects.map((p) => ({
              name: p.name,
              slug: p.slug,
              active_branch: p.active_branch,
            })),
          )
        }
      })
      .catch(() => {
        // Keep empty list if FDE endpoint is unavailable
      })
    return () => {
      active = false
    }
  }, [])

  const buildReportData = (): BusinessAnalysisReportData => ({
    generatedAt: new Date(),
    locale,
    activeExpert: activeExpert
      ? {
          name: activeExpert.name,
          category: activeExpert.category,
          department: activeExpert.department,
          summary: activeExpert.summary,
        }
      : undefined,
    schedule: SCHEDULE,
    riskAlerts: RISK_ALERTS,
    nplStats: NPL_STATS,
    weeklyTasks: WEEKLY_TASKS,
    categoryShare: CATEGORY_SHARE,
    sessionCount,
    favoriteNames,
    recentNames,
    taskReplies,
    fdeProjects,
  })

  const previewMarkdown = useMemo(() => {
    if (!previewOpen) return ''
    return buildBusinessReportMarkdown(buildReportData())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewOpen, locale, activeExpert, sessionCount, favoriteNames, recentNames, taskReplies, fdeProjects])

  const showNotice = (msg: string) => {
    setStatusMessage(msg)
    setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev))
    }, 4000)
  }

  const handleExportMarkdown = () => {
    const data = buildReportData()
    const md = buildBusinessReportMarkdown(data)
    const filename = buildReportFilename(data.generatedAt, 'md', locale)
    // Prepend UTF-8 BOM so desktop editors on all OSes detect Chinese cleanly
    const blob = new Blob(['\uFEFF', md], { type: 'text/markdown;charset=utf-8' })
    triggerFileDownload(blob, filename)
    showNotice(isZh ? `已导出 Markdown：${filename}` : `Exported Markdown: ${filename}`)
  }

  const handleExportPdf = async () => {
    if (exportingPdf) return
    setExportingPdf(true)
    try {
      const data = buildReportData()
      const filename = buildReportFilename(data.generatedAt, 'pdf', locale)
      const blob = await renderReportToPdfBlob(data)
      triggerFileDownload(blob, filename)
      showNotice(isZh ? `已导出 PDF：${filename}` : `Exported PDF: ${filename}`)
    } catch {
      showNotice(isZh ? 'PDF 导出失败，请重试' : 'Failed to export PDF, please retry')
    } finally {
      setExportingPdf(false)
    }
  }

  const handleCopyMarkdown = () => {
    if (!previewMarkdown) return
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(previewMarkdown).catch(() => {})
    }
    setCopied(true)
    setTimeout(() => {
      setCopied(false)
    }, 1800)
  }

  return (
    <section className="dsh-report-bar" aria-label={isZh ? '业务分析报告导出' : 'Export business analysis report'}>
      <div className="dsh-report-bar-info">
        <span className="dsh-report-bar-badge" aria-hidden="true">
          <FileText size={16} />
        </span>
        <div className="dsh-report-bar-copy">
          <h2 className="dsh-report-bar-title">
            {isZh ? '当前业务分析报告' : 'Current Business Analysis Report'}
          </h2>
          <p className="dsh-report-bar-desc">
            {isZh
              ? `整合今日日程（${SCHEDULE.length}）、风险预警（${RISK_ALERTS.length}）、运营指标与当前分析记录（${taskReplies.length}），支持一键导出。`
              : `Combines schedule (${SCHEDULE.length}), risk alerts (${RISK_ALERTS.length}), metrics, and analysis entries (${taskReplies.length}).`}
          </p>
        </div>
      </div>

      <div className="dsh-report-bar-actions">
        <button
          type="button"
          className="dsh-prim-btn dsh-prim-btn--ghost"
          onClick={() => {
            setPreviewOpen(true)
          }}
        >
          <Eye size={14} />
          <span>{isZh ? '预览报告' : 'Preview'}</span>
        </button>
        <button
          type="button"
          className="dsh-prim-btn dsh-prim-btn--outline"
          onClick={handleExportMarkdown}
        >
          <FileText size={14} />
          <span>{isZh ? '导出 Markdown' : 'Export Markdown'}</span>
        </button>
        <button
          type="button"
          className="dsh-prim-btn dsh-prim-btn--primary"
          disabled={exportingPdf}
          onClick={() => {
            void handleExportPdf()
          }}
        >
          <FileDown size={14} />
          <span>
            {exportingPdf
              ? isZh
                ? '正在生成 PDF...'
                : 'Generating PDF...'
              : isZh
                ? '导出 PDF'
                : 'Export PDF'}
          </span>
        </button>
      </div>

      {statusMessage ? (
        <div className="dsh-report-status" role="status" aria-live="polite">
          <Check size={14} />
          <span>{statusMessage}</span>
        </div>
      ) : null}

      <Modal
        open={previewOpen}
        title={isZh ? '当前业务分析报告预览' : 'Business Analysis Report Preview'}
        description={
          isZh
            ? '以下内容与导出的 Markdown / PDF 文件保持一致，可直接复制或一键下载。'
            : 'Exact report content for Markdown and PDF export.'
        }
        closeLabel={isZh ? '关闭预览' : 'Close preview'}
        onClose={() => {
          setPreviewOpen(false)
        }}
        className="dsh-report-preview-modal"
        footer={
          <>
            <button
              type="button"
              className="dsh-prim-btn dsh-prim-btn--ghost"
              onClick={handleCopyMarkdown}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? (isZh ? '已复制' : 'Copied') : isZh ? '复制 Markdown' : 'Copy Markdown'}</span>
            </button>
            <button
              type="button"
              className="dsh-prim-btn dsh-prim-btn--outline"
              onClick={handleExportMarkdown}
            >
              <FileText size={14} />
              <span>{isZh ? '导出 Markdown' : 'Export Markdown'}</span>
            </button>
            <button
              type="button"
              className="dsh-prim-btn dsh-prim-btn--primary"
              disabled={exportingPdf}
              onClick={() => {
                void handleExportPdf()
              }}
            >
              <FileDown size={14} />
              <span>{isZh ? '导出 PDF' : 'Export PDF'}</span>
            </button>
          </>
        }
      >
        <pre className="dsh-report-preview-pre">{previewMarkdown}</pre>
      </Modal>
    </section>
  )
}
