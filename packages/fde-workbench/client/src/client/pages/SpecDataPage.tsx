import { useEffect, useState, type ReactNode } from 'react'
import { fdeFetch, type ProjectItem } from '../api.ts'
import { WorkbenchShell } from '../components/WorkbenchShell.tsx'
import css from '../WorkbenchPanel.module.css'

interface ProfileCol {
  name: string
  nullRate: number
  distinctCount: number
}

interface ProfileTable {
  tableName: string
  rowCount: number
  primaryKeyCandidate: string | null
  columns: ProfileCol[]
}

export function SpecDataPage(): ReactNode {
  const [projects, setProjects] = useState<ProjectItem[]>([])
  const [pid, setPid] = useState('')
  const [tab, setTab] = useState<'spec' | 'tacit'>('spec')
  const [specYaml, setSpecYaml] = useState('')
  const [tacitYaml, setTacitYaml] = useState('')
  const [tables, setTables] = useState<ProfileTable[]>([])
  const [log, setLog] = useState('')

  useEffect(() => {
    void fdeFetch<{ projects: ProjectItem[] }>('/projects').then((r) => {
      if (r.ok && r.data && r.data.projects.length > 0) {
        setProjects(r.data.projects)
        setPid(r.data.projects[0]!.id)
      }
    })
  }, [])

  useEffect(() => {
    if (!pid) return
    void fdeFetch<{ content: string }>(`/projects/${encodeURIComponent(pid)}/spec`).then((r) => {
      if (r.ok && r.data) setSpecYaml(r.data.content)
    })
    void fdeFetch<{ content: string }>(`/projects/${encodeURIComponent(pid)}/tacit-rules`).then((r) => {
      if (r.ok && r.data) setTacitYaml(r.data.content)
    })
  }, [pid])

  const saveActive = async (): Promise<void> => {
    if (!pid) return
    const endpoint = tab === 'spec' ? '/spec' : '/tacit-rules'
    const content = tab === 'spec' ? specYaml : tacitYaml
    const res = await fdeFetch(`/projects/${encodeURIComponent(pid)}${endpoint}`, { method: 'PUT', body: { content } })
    setLog(JSON.stringify(res.data ?? res.error, null, 2))
  }

  const runSampleProbe = async (): Promise<void> => {
    if (!pid) return
    const res = await fdeFetch<{ snapshot?: { tables?: ProfileTable[] } }>(`/projects/${encodeURIComponent(pid)}/data-probe`, {
      method: 'POST',
      body: {
        sourceName: 'ecif_dws_sample',
        tables: {
          dws_cust_view: [
            { cust_id: 'C1001', aum_bal: 520000, kyc_lvl: 'R3', risk_flag: null },
            { cust_id: 'C1002', aum_bal: 180000, kyc_lvl: 'R2', risk_flag: null },
          ],
        },
      },
    })
    if (res.ok && res.data?.snapshot?.tables) setTables(res.data.snapshot.tables)
    setLog(JSON.stringify(res.data ?? res.error, null, 2))
  }

  return (
    <WorkbenchShell
      title="需求 Spec 与数据探查台"
      subtitle="业务规格契约 · 隐形规则 · 源库脏数据与空值率剖析"
      projects={projects}
      selectedPid={pid}
      onSelectPid={setPid}
      rawLog={log}
      actions={
        <button type="button" className={css.btn} onClick={() => void saveActive()}>
          保存当前契约
        </button>
      }
    >
      <div className={css.split5050}>
        <section className={css.card}>
          <div className={css.tabs}>
            <button type="button" className={`${css.tabBtn} ${tab === 'spec' ? css.tabBtnActive : ''}`} onClick={() => setTab('spec')}>
              业务规格 spec.yaml
            </button>
            <button type="button" className={`${css.tabBtn} ${tab === 'tacit' ? css.tabBtnActive : ''}`} onClick={() => setTab('tacit')}>
              隐形规则 tacit_rules.yaml
            </button>
          </div>
          <textarea
            className={css.textarea}
            style={{ minHeight: 340 }}
            value={tab === 'spec' ? specYaml : tacitYaml}
            onChange={(e) => (tab === 'spec' ? setSpecYaml(e.target.value) : setTacitYaml(e.target.value))}
          />
        </section>

        <section className={css.card}>
          <div className={css.cardHead}>
            <div>
              <h2 className={css.cardTitle}>源库脱敏样本只读探查</h2>
              <div className={css.cardSubtitle}>空值率 &gt;= 30% 自动高亮提示三值 UNKNOWN 兜底</div>
            </div>
            <button type="button" className={css.btnSecondary} onClick={() => void runSampleProbe()}>
              运行数据探查
            </button>
          </div>

          {tables.length === 0 ? (
            <div className={css.cardSubtitle}>点击「运行数据探查」生成字段空值率与 gap_analysis.md 缺口单。</div>
          ) : (
            tables.map((t) => (
              <div key={t.tableName} style={{ marginBottom: 14 }}>
                <div className={css.row} style={{ marginBottom: 8 }}>
                  <strong>{t.tableName}</strong>
                  <span className={css.badgeInfo}>样本 {t.rowCount} 行</span>
                  <span className={css.badgeOk}>候选主键: {t.primaryKeyCandidate ?? '未识别'}</span>
                </div>
                <table className={css.table}>
                  <thead>
                    <tr>
                      <th>字段名</th>
                      <th>去重数</th>
                      <th>空值率</th>
                      <th>三值风险</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.columns.map((c) => {
                      const highNull = c.nullRate >= 0.3
                      return (
                        <tr key={c.name}>
                          <td><code>{c.name}</code></td>
                          <td>{c.distinctCount}</td>
                          <td style={{ width: 130 }}>
                            <div className={css.progressTrack}>
                              <div
                                className={css.progressFill}
                                style={{
                                  width: `${Math.round(c.nullRate * 100)}%`,
                                  background: highNull ? '#ff7d00' : '#00b42a',
                                }}
                              />
                            </div>
                          </td>
                          <td>
                            <span className={highNull ? css.badgeWarn : css.badgeOk}>
                              {highNull ? `${Math.round(c.nullRate * 100)}% 需 UNKNOWN 兜底` : '正常'}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ))
          )}
        </section>
      </div>
    </WorkbenchShell>
  )
}
