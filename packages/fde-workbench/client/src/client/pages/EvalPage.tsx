import { useEffect, useState, type ReactNode } from 'react'
import { fdeFetch, type ProjectItem } from '../api.ts'
import { WorkbenchShell } from '../components/WorkbenchShell.tsx'
import { EvalFlywheelPage } from './EvalFlywheelPage.tsx'

export function EvalPage(): ReactNode {
  const [projects, setProjects] = useState<ProjectItem[]>([])
  const [pid, setPid] = useState('')
  const [l5P95, setL5P95] = useState<number>(1820)
  const [prrDigest, setPrrDigest] = useState<string>('')
  const [toast, setToast] = useState('')

  useEffect(() => {
    void fdeFetch<{ projects: ProjectItem[] }>('/projects').then((r) => {
      if (r.ok && r.data && r.data.projects.length > 0) {
        setProjects(r.data.projects)
        setPid(r.data.projects[0]!.id)
      }
    })
  }, [])

  const notify = (msg: string): void => {
    setToast(msg)
    setTimeout(() => setToast(''), 2600)
  }

  const runL5 = async (): Promise<void> => {
    if (!pid) return
    const res = await fdeFetch<{ stats?: { p95Ms: number } }>(
      `/projects/${encodeURIComponent(pid)}/eval/l5-shadow-replay`,
      { method: 'POST', body: { concurrency: 2, pricePer1kInput: 0.002, pricePer1kOutput: 0.006 } },
    )
    if (res.ok && res.data?.stats?.p95Ms !== undefined) {
      setL5P95(res.data.stats.p95Ms)
      notify(`L5 影子流量压测完成，P95 = ${res.data.stats.p95Ms}ms`)
    }
  }

  const exportPrr = async (): Promise<void> => {
    if (!pid) return
    const res = await fdeFetch<{ digest?: string }>(
      `/projects/${encodeURIComponent(pid)}/eval/export-prr`,
      { method: 'POST', body: {} },
    )
    if (res.ok && res.data?.digest) {
      setPrrDigest(res.data.digest)
      notify('PRR 生产就绪度报告已生成并附加 SHA-256 摘要')
    }
  }

  return (
    <WorkbenchShell
      title="评测与回流中心（L3 / L4 / L5）"
      subtitle="FDE Studio · 8798 独立评测台 · Staging Diff 回流与 PRR 签发"
      projects={projects}
      selectedPid={pid}
      onSelectPid={setPid}
    >
      <div className="fde-studio-root">
        <EvalFlywheelPage
          l5P95={l5P95}
          prrDigest={prrDigest}
          onRunL5={runL5}
          onExportPrr={exportPrr}
          onNotify={notify}
        />
        {toast && <div className="toast">{toast}</div>}
      </div>
    </WorkbenchShell>
  )
}
