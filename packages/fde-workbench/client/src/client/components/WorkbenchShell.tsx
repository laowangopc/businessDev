import { useState, type ReactNode } from 'react'
import type { ProjectItem } from '../api.ts'
import css from '../WorkbenchPanel.module.css'

export interface WorkbenchShellProps {
  title: string
  subtitle: string
  projects?: ProjectItem[]
  selectedPid?: string
  onSelectPid?: (pid: string) => void
  gates?: Record<string, string>
  actions?: ReactNode
  rawLog?: string
  children: ReactNode
}

const GATE_KEYS = ['L0', 'L1', 'L2', 'L3', 'L4_SYNC'] as const

export function WorkbenchShell(props: WorkbenchShellProps): ReactNode {
  const [logOpen, setLogOpen] = useState(false)

  return (
    <div className={css.shell}>
      <header className={css.topbar}>
        <div className={css.topbarLeft}>
          <span className={css.breadcrumb}>{props.title}</span>
          <span className={css.subTag}>· {props.subtitle}</span>
        </div>

        <div className={css.gateStrip} aria-label="L0-L4 质量门禁状态">
          {GATE_KEYS.map((k) => {
            const st = props.gates?.[k] ?? 'missing'
            const cls =
              st === 'pass'
                ? `${css.gatePill} ${css.gatePillPass}`
                : st === 'fail'
                  ? `${css.gatePill} ${css.gatePillFail}`
                  : css.gatePill
            return (
              <span key={k} className={cls} title={`${k}: ${st}`}>
                <span className={css.gateDot} />
                {k === 'L4_SYNC' ? 'L4' : k}
              </span>
            )
          })}
        </div>

        <div className={css.topbarRight}>
          {props.projects && props.onSelectPid && (
            <select
              className={css.select}
              style={{ maxWidth: 210 }}
              value={props.selectedPid ?? ''}
              onChange={(e) => props.onSelectPid?.(e.target.value)}
            >
              {props.projects.length === 0 && <option value="">暂无项目</option>}
              {props.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.active_branch})
                </option>
              ))}
            </select>
          )}
          {props.actions}
        </div>
      </header>

      <main className={css.body}>
        {props.children}

        {props.rawLog && (
          <div className={css.logDrawer}>
            <button
              type="button"
              className={css.logToggle}
              onClick={() => setLogOpen((v) => !v)}
            >
              <span>执行响应与审计日志</span>
              <span>{logOpen ? '收起 ▲' : '展开详情 ▼'}</span>
            </button>
            {logOpen && <pre className={css.pre}>{props.rawLog}</pre>}
          </div>
        )}
      </main>
    </div>
  )
}
