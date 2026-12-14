import { useEffect, useState, type ReactNode } from 'react'
import { fdeFetch, type ProjectItem } from '../api.ts'
import { WorkbenchShell } from '../components/WorkbenchShell.tsx'
import css from '../WorkbenchPanel.module.css'

export function SkillAgentPage(): ReactNode {
  const [projects, setProjects] = useState<ProjectItem[]>([])
  const [pid, setPid] = useState('')
  const [skillSlug, setSkillSlug] = useState('')
  const [tab, setTab] = useState<'route' | 'drift'>('drift')
  const [driftCount, setDriftCount] = useState<number | null>(null)
  const [log, setLog] = useState('')

  useEffect(() => {
    void fdeFetch<{ projects: ProjectItem[] }>('/projects').then((r) => {
      if (r.ok && r.data && r.data.projects.length > 0) {
        setProjects(r.data.projects)
        setPid(r.data.projects[0]!.id)
      }
    })
  }, [])

  const callAction = async (endpoint: string, body: Record<string, unknown>): Promise<void> => {
    if (!pid) return
    const res = await fdeFetch<{ report?: { driftCount?: number } }>(
      `/projects/${encodeURIComponent(pid)}${endpoint}`,
      { method: 'POST', body },
    )
    if (res.data?.report?.driftCount !== undefined) {
      setDriftCount(res.data.report.driftCount)
    }
    setLog(JSON.stringify(res.data ?? res.error, null, 2))
  }

  return (
    <WorkbenchShell
      title="技能与 Agent 装配台（L2）"
      subtitle="skill-creator v2.1.0 --profile production · 多路由冲突与 _shared 脚本漂移治理"
      projects={projects}
      selectedPid={pid}
      onSelectPid={setPid}
      rawLog={log}
      actions={
        <button type="button" className={css.btn} onClick={() => void callAction('/skills/validate', skillSlug ? { skillSlug } : {})}>
          v2.1.0 生产级校验
        </button>
      }
    >
      <div className={css.kpiRow3}>
        <div className={css.kpiCard}>
          <div className={css.kpiLabel}>校验标准</div>
          <div className={css.kpiValue}>v2.1.0</div>
          <div className={css.kpiMeta}>--profile production 强约束</div>
        </div>
        <div className={css.kpiCard}>
          <div className={css.kpiLabel}>_shared 公共脚本漂移</div>
          <div className={css.kpiValue}>{driftCount ?? '-'}</div>
          <div className={css.kpiMeta}>目标：0 漂移 · 单一来源</div>
        </div>
        <div className={css.kpiCard}>
          <div className={css.kpiLabel}>主 Agent 收口规范</div>
          <div className={css.kpiValue}>按域收口</div>
          <div className={css.kpiMeta}>零黑话护栏 · FORBIDDEN 熔断</div>
        </div>
      </div>

      <section className={css.card}>
        <div className={css.cardHead}>
          <div className={css.tabs} style={{ marginBottom: 0 }}>
            <button type="button" className={`${css.tabBtn} ${tab === 'drift' ? css.tabBtnActive : ''}`} onClick={() => setTab('drift')}>
              _shared 公共脚本漂移治理
            </button>
            <button type="button" className={`${css.tabBtn} ${tab === 'route' ? css.tabBtnActive : ''}`} onClick={() => setTab('route')}>
              多路由冲突检测
            </button>
          </div>
          <div className={css.row}>
            <input className={css.input} style={{ width: 200 }} placeholder="Skill Slug（留空校验全部）" value={skillSlug} onChange={(e) => setSkillSlug(e.target.value)} />
            {tab === 'drift' ? (
              <>
                <button type="button" className={css.btnSecondary} onClick={() => void callAction('/skills/converge-scripts', { dryRun: true })}>扫描漂移</button>
                <button type="button" className={css.btn} onClick={() => void callAction('/skills/converge-scripts', {})}>一键收敛同步</button>
              </>
            ) : (
              <button type="button" className={css.btn} onClick={() => void callAction('/skills/multi-route', {})}>运行多路由冲突检测</button>
            )}
          </div>
        </div>
        <div className={css.cardSubtitle}>
          {tab === 'drift'
            ? '比对 skills/_shared/*.py 与各技能副本的 SHA-256 哈希，自动发现分叉并一键收敛。'
            : '交叉校验各技能 trigger-eval.json 正负例，阻断跨技能路由冲突。'}
        </div>
      </section>
    </WorkbenchShell>
  )
}
