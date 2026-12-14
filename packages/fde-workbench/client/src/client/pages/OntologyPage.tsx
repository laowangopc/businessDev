import { useEffect, useState, type ReactNode } from 'react'
import { fdeFetch, type ProjectItem } from '../api.ts'
import { WorkbenchShell } from '../components/WorkbenchShell.tsx'
import OntologySandboxPage from './OntologySandboxPage.tsx'

interface SchemaObj {
  id: string
  properties: Array<{ name: string; materialized?: boolean }>
}

export function OntologyPage(): ReactNode {
  const [projects, setProjects] = useState<ProjectItem[]>([])
  const [pid, setPid] = useState('')
  const [domainId, setDomainId] = useState('retail_crm_dw')
  const [schemaObjs, setSchemaObjs] = useState<SchemaObj[]>([])
  const [toast, setToast] = useState('')

  useEffect(() => {
    void fdeFetch<{ projects: ProjectItem[] }>('/projects').then((r) => {
      if (r.ok && r.data && r.data.projects.length > 0) {
        setProjects(r.data.projects)
        setPid(r.data.projects[0]!.id)
      }
    })
  }, [])

  useEffect(() => {
    if (!pid || !domainId.trim()) return
    void fdeFetch<{ schema?: { objectTypes?: SchemaObj[] } }>(
      `/projects/${encodeURIComponent(pid)}/ontology/schema?domainId=${encodeURIComponent(domainId.trim())}`,
    ).then((r) => {
      setSchemaObjs(r.ok && r.data?.schema?.objectTypes ? r.data.schema.objectTypes : [])
    })
  }, [pid, domainId])

  const notify = (msg: string): void => {
    setToast(msg)
    setTimeout(() => setToast(''), 2600)
  }

  return (
    <WorkbenchShell
      title="本体与三值规则沙箱台（L1）"
      subtitle="FDE Studio · 薄切片本体与三值逻辑沙箱"
      projects={projects}
      selectedPid={pid}
      onSelectPid={setPid}
    >
      <div className="fde-studio-root">
        <OntologySandboxPage
          domainId={domainId}
          onDomainChange={setDomainId}
          schemaObjs={schemaObjs}
          onNotify={notify}
        />
        {toast && <div className="toast">{toast}</div>}
      </div>
    </WorkbenchShell>
  )
}
