import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, Copy, RefreshCw, ShieldAlert, Terminal, Wrench } from 'lucide-react'
import type { ProjectRecord } from '../studio-api/fde.ts'
import {
  fetchHostCapabilities,
  launchDshFixSession,
  type HostCapabilitiesPayload,
  type LaunchFixSessionPayload,
} from '../studio-api/studio-bridge.ts'
import { StudioModal, type StudioLocaleCode } from './StudioModal.tsx'

export interface HostCompatModalProps {
  open: boolean
  locale: StudioLocaleCode
  activeProject: ProjectRecord | null
  onClose: () => void
  onNotify?: (msg: string, tone?: 'success' | 'info' | 'warning') => void
}

export function HostCompatModal({
  open,
  locale,
  activeProject,
  onClose,
  onNotify,
}: HostCompatModalProps): ReactNode {
  const [loading, setLoading] = useState(false)
  const [report, setReport] = useState<HostCapabilitiesPayload | null>(null)
  const [fixBusy, setFixBusy] = useState(false)
  const [fixResult, setFixResult] = useState<LaunchFixSessionPayload | null>(null)
  const [copied, setCopied] = useState(false)
  const notifyRef = useRef(onNotify)
  notifyRef.current = onNotify

  const refresh = useCallback(async () => {
    setLoading(true)
    const res = await fetchHostCapabilities()
    setLoading(false)
    if (res.ok && res.data) {
      setReport(res.data)
    } else {
      notifyRef.current?.(res.message, 'warning')
    }
  }, [])

  useEffect(() => {
    if (open) {
      setFixResult(null)
      setCopied(false)
      void refresh()
    }
  }, [open, refresh])

  const handleTestFixSession = async () => {
    if (!activeProject) return
    setFixBusy(true)
    const res = await launchDshFixSession(
      activeProject.id,
      '示例 L1/L2 门禁报错：检测到 query-recipes.yaml 缺少已物化字段白名单声明，请检查并补齐后回归校验。',
      'L1',
    )
    setFixBusy(false)
    if (res.ok && res.data) {
      setFixResult(res.data)
      onNotify?.(res.message, res.data.mode === 'dsh_bridge' ? 'success' : 'info')
    } else {
      onNotify?.(res.message, 'warning')
    }
  }

  const handleCopyPrompt = async () => {
    if (!fixResult?.fixPrompt) return
    try {
      await navigator.clipboard.writeText(fixResult.fixPrompt)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      onNotify?.(locale === 'zh' ? '请手动全选下方文本框复制' : 'Please copy manually', 'info')
    }
  }

  return (
    <StudioModal
      open={open}
      title={locale === 'zh' ? '运行环境兼容与升级自检' : 'Runtime Compatibility & Upgrade Check'}
      description={
        locale === 'zh'
          ? '检查工作台与底层运行环境（DSH）的隔离状态、独立数据存储与平滑升级能力。'
          : 'Check isolation from the underlying runtime, independent data storage, and smooth upgrade readiness.'
      }
      closeLabel={locale === 'zh' ? '关闭' : 'Close'}
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void refresh()}
            className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{locale === 'zh' ? '重新检测' : 'Re-check'}</span>
          </button>
          <button type="button" onClick={onClose} className="dsh-prim-btn dsh-prim-btn--primary dsh-prim-btn--sm">
            <span>{locale === 'zh' ? '完成' : 'Close'}</span>
          </button>
        </div>
      }
    >
      {loading && !report ? (
        <div className="space-y-3 py-4">
          <div className="fde-skeleton h-14 w-full" />
          <div className="fde-skeleton h-28 w-full" />
        </div>
      ) : report ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="text-[11.5px] font-medium text-slate-500">
                {locale === 'zh' ? '当前运行模式' : 'Deployment Mode'}
              </div>
              <div className="mt-1 text-[14px] font-bold text-slate-900">
                {report.deploymentMode === 'dsh_plugin'
                  ? locale === 'zh'
                    ? '底座联动模式（DSH Bridge）'
                    : 'DSH Plugin Mode (dsh-bridge v1)'
                  : locale === 'zh'
                    ? '独立运行模式（不依赖底座升级）'
                    : 'Standalone Mode'}
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-500">
                Overlay: dsh --profile web --patch ./{report.overlayPatchPath}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="text-[11.5px] font-medium text-slate-500">
                {locale === 'zh' ? '数据目录隔离（防升级丢数）' : 'Data Directory Isolation'}
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-[14px] font-bold">
                {report.dataDirIsolatedFromDshHome ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span className="text-emerald-700">
                      {locale === 'zh' ? '已独立存储（安全）' : 'Isolated (Safe)'}
                    </span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-4 w-4 text-amber-600" />
                    <span className="text-amber-700">
                      {locale === 'zh' ? '建议配置独立数据目录' : 'Configure external FDE_DATA_DIR'}
                    </span>
                  </>
                )}
              </div>
              <div className="mt-1 truncate font-mono text-[11px] text-slate-500" title={report.dataDir}>
                FDE_DATA_DIR: {report.dataDir}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="mb-2.5 text-[12.5px] font-bold text-slate-900">
              {locale === 'zh' ? '扩展能力检测（异常自动降级，不影响主流程）' : 'Optional Capabilities (Graceful Fallback)'}
            </div>
            <div className="space-y-2 text-[12px]">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2">
                <span className="font-semibold text-slate-800">
                  {locale === 'zh' ? '1. 标准运行轨迹接收' : '1. Standard Trace Ingestion'}
                </span>
                <span className="font-mono text-[11px] font-semibold text-emerald-700">
                  {locale === 'zh' ? '就绪' : 'READY'} · {report.capabilities.otlpTraces.endpoint} ({report.capabilities.otlpTraces.ingestedCount})
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2">
                <span className="font-semibold text-slate-800">
                  {locale === 'zh' ? '2. 自动修复助手联动' : '2. Auto-Fix Assistant Bridge'}
                </span>
                <span
                  className={`text-[11px] font-semibold ${
                    report.capabilities.autonomousSession.available ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {report.capabilities.autonomousSession.available
                    ? locale === 'zh'
                      ? '联动已就绪'
                      : 'BRIDGE ACTIVE'
                    : locale === 'zh'
                      ? '已降级为复制提示模式'
                      : 'DEGRADED (COPY PROMPT)'}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2">
                <span className="font-semibold text-slate-800">
                  {locale === 'zh' ? '3. 外部工具目录发现' : '3. External Tool Registry'}
                </span>
                <span
                  className={`font-mono text-[11px] font-semibold ${
                    report.capabilities.mcpRegistry.available ? 'text-emerald-700' : 'text-slate-600'
                  }`}
                >
                  {report.capabilities.mcpRegistry.mode.toUpperCase()} ({report.capabilities.mcpRegistry.serverCount})
                </span>
              </div>
            </div>

            {report.upgradeReadiness.checks.length > 0 ? (
              <div className="mt-3 border-t border-slate-100 pt-2.5 space-y-1.5">
                {report.upgradeReadiness.checks.map((chk) => (
                  <div key={chk.name} className="flex items-start gap-2 text-[11.5px] text-slate-600">
                    <span className={`font-semibold ${chk.ok ? 'text-emerald-600' : 'text-amber-600'}`}>
                      [{chk.ok ? (locale === 'zh' ? '通过' : 'PASS') : (locale === 'zh' ? '提醒' : 'WARN')}]
                    </span>
                    <span>{chk.detail}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[12.5px] font-bold text-slate-900">
                <Wrench className="h-4 w-4 text-blue-600" />
                <span>
                  {locale === 'zh'
                    ? '自动修复降级演练（验证升级异常时工作台仍可用）'
                    : 'Test Auto-Fix Fallback'}
                </span>
              </div>
              <button
                type="button"
                disabled={!activeProject || fixBusy}
                onClick={() => void handleTestFixSession()}
                className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm bg-white"
              >
                <Terminal className="h-3.5 w-3.5 text-blue-600" />
                <span>
                  {fixBusy
                    ? locale === 'zh'
                      ? '检测中...'
                      : 'Testing...'
                    : locale === 'zh'
                      ? '运行降级演练'
                      : 'Run Fallback Test'}
                </span>
              </button>
            </div>

            {fixResult ? (
              <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                  <span className="font-mono font-semibold text-blue-700">
                    mode={fixResult.mode}
                    {fixResult.recommendedModel ? ` · model=${fixResult.recommendedModel}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyPrompt()}
                    className="inline-flex items-center gap-1 text-[11.5px] font-medium text-blue-600 hover:underline cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                    <span>{copied ? (locale === 'zh' ? '已复制' : 'Copied') : locale === 'zh' ? '复制上下文' : 'Copy Prompt'}</span>
                  </button>
                </div>
                {fixResult.degradedReason ? (
                  <p className="text-[11.5px] text-amber-700">{fixResult.degradedReason}</p>
                ) : null}
                <pre className="max-h-36 overflow-auto whitespace-pre-wrap rounded-md bg-slate-50 p-2.5 font-mono text-[11px] text-slate-700">
                  {fixResult.fixPrompt}
                </pre>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </StudioModal>
  )
}
