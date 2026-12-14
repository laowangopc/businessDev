import { useEffect, useState, type ReactNode } from 'react'
import { Check, Copy, Sparkles, Terminal } from 'lucide-react'
import {
  launchDshFixSession,
  type LaunchFixSessionPayload,
} from '../studio-api/studio-bridge.ts'
import { StudioModal, type StudioLocaleCode } from './StudioModal.tsx'

export interface AutoFixModalProps {
  open: boolean
  locale: StudioLocaleCode
  projectId: string | null
  projectName?: string
  branch?: string
  gateLevel: 'L1' | 'L2' | 'L3' | 'L4'
  stageLabelZh: string
  stageLabelEn: string
  defaultIssue: string
  onClose: () => void
  onNotify: (msg: string, tone?: 'success' | 'info' | 'warning') => void
}

export function AutoFixModal({
  open,
  locale,
  projectId,
  projectName,
  branch,
  gateLevel,
  stageLabelZh,
  stageLabelEn,
  defaultIssue,
  onClose,
  onNotify,
}: AutoFixModalProps): ReactNode {
  const [issueText, setIssueText] = useState(defaultIssue)
  const [launching, setLaunching] = useState(false)
  const [result, setResult] = useState<LaunchFixSessionPayload | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (open) {
      setIssueText(defaultIssue)
      setResult(null)
      setCopied(false)
    }
  }, [open, defaultIssue])

  const handleLaunch = async () => {
    if (!projectId || !issueText.trim() || launching) return
    setLaunching(true)
    const res = await launchDshFixSession(projectId, issueText.trim(), gateLevel)
    setLaunching(false)
    if (res.ok && res.data) {
      setResult(res.data)
      onNotify(res.message, res.data.mode === 'dsh_bridge' ? 'success' : 'info')
    } else {
      onNotify(res.message, 'warning')
    }
  }

  const handleCopyPrompt = () => {
    if (!result?.fixPrompt) return
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(result.fixPrompt).catch(() => {})
    }
    setCopied(true)
    onNotify(
      locale === 'zh' ? '已复制修复指令与项目上下文' : 'Copied fix prompt & project context',
      'success',
    )
    setTimeout(() => setCopied(false), 1800)
  }

  return (
    <StudioModal
      open={open}
      title={locale === 'zh' ? '智能修复助手' : 'Auto-Fix Assistant'}
      description={
        locale === 'zh'
          ? `围绕「${stageLabelZh}」自动整理项目分支、只读红线与报错上下文，一键发起修复或生成可执行修复指引。`
          : `Packages branch, read-only boundaries, and ${stageLabelEn} issue context to launch or copy an automated fix.`
      }
      closeLabel={locale === 'zh' ? '关闭' : 'Close'}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="dsh-prim-btn dsh-prim-btn--outline"
          >
            {locale === 'zh' ? '关闭' : 'Close'}
          </button>
          <button
            type="button"
            disabled={!projectId || !issueText.trim() || launching}
            onClick={() => void handleLaunch()}
            className="dsh-prim-btn dsh-prim-btn--primary"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              {launching
                ? locale === 'zh'
                  ? '正在生成修复会话...'
                  : 'Launching...'
                : result
                  ? locale === 'zh'
                    ? '重新生成修复指引'
                    : 'Regenerate Fix'
                  : locale === 'zh'
                    ? '一键发起智能修复'
                    : 'Launch Auto-Fix'}
            </span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-[12px] text-slate-600">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-800">{projectName ?? '-'}</span>
            <span className="text-slate-300">·</span>
            <span className="font-mono text-slate-600">{branch ?? 'main'}</span>
          </div>
          <span className="font-semibold text-blue-700">
            {locale === 'zh' ? `${stageLabelZh} (${gateLevel})` : `${stageLabelEn} (${gateLevel})`}
          </span>
        </div>

        <div>
          <label htmlFor="fde-autofix-issue" className="mb-1.5 block text-[12.5px] font-semibold text-slate-700">
            {locale === 'zh' ? '待修复问题与排查背景' : 'Issue Summary & Context'}
          </label>
          <textarea
            id="fde-autofix-issue"
            rows={3}
            value={issueText}
            onChange={(e) => setIssueText(e.target.value)}
            placeholder={
              locale === 'zh'
                ? '描述需要修复的规则缺口、脚本漂移或评测偏差...'
                : 'Describe the rule gap, script drift, or evaluation deviation to fix...'
            }
            className="dsh-prim-input text-[12.5px] leading-relaxed"
          />
        </div>

        {result ? (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Terminal className="h-4 w-4 text-blue-600" />
                <span className="text-[13px] font-bold text-slate-900">
                  {result.mode === 'dsh_bridge'
                    ? locale === 'zh'
                      ? `已唤起自动化修复会话 · ${result.sessionId}`
                      : `Fix Session Active · ${result.sessionId}`
                    : locale === 'zh'
                      ? '已生成标准修复指引（安全降级模式）'
                      : 'Fix Prompt Ready (Standalone Mode)'}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCopyPrompt}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700 cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? (locale === 'zh' ? '已复制' : 'Copied') : locale === 'zh' ? '复制修复指令' : 'Copy Prompt'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-[11.5px] text-slate-600 sm:grid-cols-2">
              <div className="truncate">
                <span className="text-slate-400">{locale === 'zh' ? '工作目录：' : 'Workspace: '}</span>
                <span className="font-mono text-slate-700">{result.workspacePath}</span>
              </div>
              <div className="truncate">
                <span className="text-slate-400">{locale === 'zh' ? '推荐执行模型：' : 'Model: '}</span>
                <span className="font-mono font-semibold text-blue-700">
                  {result.recommendedModel ?? (locale === 'zh' ? '使用默认行内模型' : 'Default model')}
                </span>
              </div>
            </div>

            <pre className="max-h-52 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11.5px] leading-relaxed text-slate-200 whitespace-pre-wrap">
              {result.fixPrompt}
            </pre>
          </div>
        ) : null}
      </div>
    </StudioModal>
  )
}
