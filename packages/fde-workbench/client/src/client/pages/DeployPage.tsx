import { useEffect, useState, type ReactNode } from 'react'
import { fdeFetch, type ProjectItem } from '../api.ts'
import { WorkbenchShell } from '../components/WorkbenchShell.tsx'
import css from '../WorkbenchPanel.module.css'

interface AdapterItem {
  id: string
  adapter_type: string
  base_url: string | null
  protected_domains: string[]
  masked_credential: string
}

export function DeployPage(): ReactNode {
  const [projects, setProjects] = useState<ProjectItem[]>([])
  const [pid, setPid] = useState('')
  const [adapters, setAdapters] = useState<AdapterItem[]>([])
  const [adapterType, setAdapterType] = useState<'bomp65' | 'openapi_generic' | 'offline_bundle'>('bomp65')
  const [baseUrl, setBaseUrl] = useState('http://10.0.0.20:8080')
  const [protectedText, setProtectedText] = useState('ipc_mfg_dd')
  const [openApiToken, setOpenApiToken] = useState('')
  const [chatPath, setChatPath] = useState('/v1/chat-messages')
  const [answerDotPath, setAnswerDotPath] = useState('data.answer')
  const [log, setLog] = useState('')

  const loadAdapters = async (projectId: string): Promise<void> => {
    const res = await fdeFetch<{ adapters: AdapterItem[] }>(`/projects/${encodeURIComponent(projectId)}/adapters`)
    if (res.ok && res.data) setAdapters(res.data.adapters)
  }

  useEffect(() => {
    void fdeFetch<{ projects: ProjectItem[] }>('/projects').then((r) => {
      if (r.ok && r.data && r.data.projects.length > 0) {
        setProjects(r.data.projects)
        setPid(r.data.projects[0]!.id)
      }
    })
  }, [])

  useEffect(() => {
    if (pid) void loadAdapters(pid)
  }, [pid])

  const addAdapter = async (): Promise<void> => {
    if (!pid) return
    const protectedDomains = protectedText.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean)
    const mappingConfig =
      adapterType === 'openapi_generic'
        ? {
            chatInvoke: {
              method: 'POST',
              path: chatPath,
              requestMap: { agentKey: 'inputs.agent', question: 'query' },
              responseMap: { answer: answerDotPath },
            },
          }
        : undefined
    const res = await fdeFetch(`/projects/${encodeURIComponent(pid)}/adapters`, {
      method: 'POST',
      body: { adapterType, baseUrl, openApiToken, protectedDomains, ...(mappingConfig ? { mappingConfig } : {}) },
    })
    setLog(JSON.stringify(res.data ?? res.error, null, 2))
    if (res.ok) {
      setOpenApiToken('')
      await loadAdapters(pid)
    }
  }

  const runPreflight = async (aid: string): Promise<void> => {
    const res = await fdeFetch(`/projects/${encodeURIComponent(pid)}/adapters/${encodeURIComponent(aid)}/preflight`, { method: 'POST' })
    setLog(JSON.stringify(res.data ?? res.error, null, 2))
  }

  const exportOffline = async (aid: string): Promise<void> => {
    const res = await fdeFetch(`/projects/${encodeURIComponent(pid)}/adapters/${encodeURIComponent(aid)}/sync`, {
      method: 'POST',
      body: { action: 'exportOffline' },
    })
    setLog(JSON.stringify(res.data ?? res.error, null, 2))
  }

  return (
    <WorkbenchShell
      title="平台适配与发布台（L0）"
      subtitle="可插拔认知平台适配 · 只读保护红线硬拦截 · 10 秒排雷与离线导出"
      projects={projects}
      selectedPid={pid}
      onSelectPid={setPid}
      rawLog={log}
    >
      <div className={css.dangerBanner}>
        <span>🛡️ 只读保护红线已启用：{protectedText || 'ipc_mfg_dd'} 禁止任何写同步（适配器层发包前硬拦截）</span>
        <span className={css.badgeErr}>ProtectedDomainGuard</span>
      </div>

      <div className={css.modeGrid}>
        <button type="button" className={`${css.modeCard} ${adapterType === 'bomp65' ? css.modeCardActive : ''}`} onClick={() => setAdapterType('bomp65')}>
          <strong>Bomp65Adapter</strong>
          <div className={css.cardSubtitle} style={{ marginTop: 4 }}>内置 BOMP 6.5 参考实现 · 全量 API 映射</div>
        </button>
        <button type="button" className={`${css.modeCard} ${adapterType === 'openapi_generic' ? css.modeCardActive : ''}`} onClick={() => setAdapterType('openapi_generic')}>
          <strong>OpenApiGenericAdapter</strong>
          <div className={css.cardSubtitle} style={{ marginTop: 4 }}>声明式 OpenAPI 映射 · 适配 Dify/百炼/自研</div>
        </button>
        <button type="button" className={`${css.modeCard} ${adapterType === 'offline_bundle' ? css.modeCardActive : ''}`} onClick={() => setAdapterType('offline_bundle')}>
          <strong>OfflineBundleAdapter</strong>
          <div className={css.cardSubtitle} style={{ marginTop: 4 }}>目标平台无管理 API 时兜底导出离线包</div>
        </button>
      </div>

      <section className={css.card}>
        <div className={css.cardHead}>
          <h2 className={css.cardTitle}>登记目标平台连接</h2>
        </div>
        <div className={css.row} style={{ marginBottom: 14 }}>
          <input className={css.input} style={{ flex: 1.2 }} placeholder="内网平台 Base URL" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
          <input className={css.input} style={{ flex: 1 }} placeholder="只读保护域（逗号分隔）" value={protectedText} onChange={(e) => setProtectedText(e.target.value)} />
          <input className={css.input} style={{ flex: 1 }} type="password" placeholder="Open API ock_ Token" value={openApiToken} onChange={(e) => setOpenApiToken(e.target.value)} />
          <button type="button" className={css.btn} onClick={() => void addAdapter()}>保存适配器</button>
        </div>

        {adapterType === 'openapi_generic' && (
          <div className={css.row} style={{ marginBottom: 14 }}>
            <input className={css.input} style={{ flex: 1 }} placeholder="Chat 端点 Path（如 /v1/chat-messages）" value={chatPath} onChange={(e) => setChatPath(e.target.value)} />
            <input className={css.input} style={{ flex: 1 }} placeholder="响应 Answer 点路径（如 data.answer）" value={answerDotPath} onChange={(e) => setAnswerDotPath(e.target.value)} />
            <span className={css.badgeInfo}>声明式 OpenAPI 映射已启用</span>
          </div>
        )}

        <div className={css.list}>
          {adapters.map((a) => (
            <div key={a.id} className={css.listItem}>
              <div>
                <div className={css.row} style={{ gap: 6 }}>
                  <strong>{a.adapter_type}</strong>
                  <span className={css.badgeNeutral}>{a.base_url ?? '离线模式'}</span>
                  <span className={css.badgeErr}>保护域: {a.protected_domains.join(', ') || '无'}</span>
                </div>
                <div className={css.cardSubtitle} style={{ marginTop: 4 }}>凭据：{a.masked_credential}</div>
              </div>
              <div className={css.row}>
                <button type="button" className={css.btnSecondary} onClick={() => void runPreflight(a.id)}>L0 10秒排雷</button>
                <button type="button" className={css.btn} onClick={() => void exportOffline(a.id)}>导出离线包</button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </WorkbenchShell>
  )
}
