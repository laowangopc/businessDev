import { useEffect, useState, type ReactNode } from 'react'
import { fdeFetch, type LlmProfileItem, type ProjectItem } from '../api.ts'
import { WorkbenchShell } from '../components/WorkbenchShell.tsx'
import { ProjectsLlmPage, type StudioProfile, type StudioProject } from './ProjectsLlmPage.tsx'

export function ProjectsPage(): ReactNode {
  const [projects, setProjects] = useState<ProjectItem[]>([])
  const [profiles, setProfiles] = useState<LlmProfileItem[]>([])
  const [toast, setToast] = useState('')

  const refresh = async (): Promise<void> => {
    const [pRes, lRes] = await Promise.all([
      fdeFetch<{ projects: ProjectItem[] }>('/projects'),
      fdeFetch<{ profiles: LlmProfileItem[] }>('/llm-profiles'),
    ])
    if (pRes.ok && pRes.data) setProjects(pRes.data.projects)
    if (lRes.ok && lRes.data) setProfiles(lRes.data.profiles)
  }

  useEffect(() => {
    void refresh()
  }, [])

  const notify = (msg: string): void => {
    setToast(msg)
    setTimeout(() => setToast(''), 2600)
  }

  const studioProjects: StudioProject[] = projects.map((p) => ({
    id: p.id,
    name: p.name,
    domain: p.slug.includes('credit') ? '公司信贷' : p.slug.includes('npl') ? '不良资产' : '零售银行',
    template: p.slug.includes('credit')
      ? 'credit_corp'
      : p.slug.includes('npl')
        ? 'npl_recovery'
        : p.slug.includes('ecif')
          ? 'ecif_dws'
          : 'retail_crm',
    gates: ['pass', 'pass', 'pass', 'pending', 'pending'],
    active: true,
    protectedBlocks: 2,
  }))

  const studioProfiles: StudioProfile[] = profiles.map((m) => ({
    id: m.id,
    name: `${m.name} (${m.model_name})`,
    slot: m.role === 'reasoning' ? 'Reasoning' : 'Fast-Tool',
    online: m.capabilities?.reachable ?? true,
    keyLast4: m.masked_api_key.slice(-4),
    ttftMs: m.capabilities?.ttftMs ?? null,
    toolCalls: m.capabilities?.supportsTools ?? null,
    probe: async () => {
      const res = await fdeFetch<{ capabilities?: { ttftMs?: number; supportsTools?: boolean } }>(
        `/llm-profiles/${encodeURIComponent(m.id)}/probe`,
        { method: 'POST', body: { timeoutMs: 3000 } },
      )
      await refresh()
      return {
        ttftMs: res.data?.capabilities?.ttftMs ?? null,
        toolCalls: res.data?.capabilities?.supportsTools ?? null,
      }
    },
  }))

  return (
    <WorkbenchShell title="项目与内网算力台" subtitle="FDE Studio · 真实后端联调态">
      <div className="fde-studio-root">
        <ProjectsLlmPage
          projects={studioProjects}
          profiles={studioProfiles}
          onSelectProject={(proj) => notify(`已选中项目：${proj.name}`)}
          onRefresh={refresh}
          onNotify={(msg) => notify(msg)}
        />
        {toast && <div className="toast">{toast}</div>}
      </div>
    </WorkbenchShell>
  )
}
