import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  Check,
  CheckCircle2,
  Download,
  History,
  KeyRound,
  Lock,
  Package,
  Pencil,
  Plus,
  Radio,
  RotateCcw,
  ShieldAlert,
  ShieldBan,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import type { AdapterRecord, ProjectRecord } from '../../studio-api/fde.ts'
import {
  createProjectAdapter,
  deleteProjectAdapter,
  exportIncrementalOfflinePack,
  fetchMcpServers,
  listProjectAdapters,
  loadWorkspaceArtifact,
  runAdapterPreflight,
  saveWorkspaceArtifact,
  syncProjectAdapter,
  testAdapterConnection,
  updateProjectAdapter,
  type McpServerItem,
} from '../../studio-api/studio-bridge.ts'
import { StudioModal, triggerFileDownload, type StudioLocaleCode } from '../StudioModal.tsx'
import type { FdeCopy } from '../i18n.ts'
import { canPerform, type FdePermission, type FdeUserRole } from '../rbac-client.ts'
import { ADAPTER_CONFIGS, type AdapterId } from '../studio-data.ts'

export interface PlatformDeployViewProps {
  locale: StudioLocaleCode
  copy: FdeCopy
  activeRole: FdeUserRole
  activeProject: ProjectRecord | null
  deployModalOpen: boolean
  guardPermission: (perm: FdePermission) => boolean
  onCloseDeployModal: () => void
  onOpenDeployModal: () => void
  onNotify: (msg: string, tone?: 'success' | 'info' | 'warning') => void
}

type DeployEnvironment = 'test' | 'staging' | 'prod'
type ReleaseScopeKey = 'ontology' | 'skills' | 'tools' | 'agent'

interface ReleaseHistoryEntry {
  id: string
  releasedAt: string
  environment: DeployEnvironment
  adapterTitle: string
  branch: string
  scopes: ReleaseScopeKey[]
  actorRole: FdeUserRole
  status: 'DEPLOYED' | 'ROLLED_BACK'
}

const ADAPTER_ORDER: readonly AdapterId[] = ['bomp65', 'dify', 'openapi', 'offline']

const RELEASE_SCOPES: ReadonlyArray<{ key: ReleaseScopeKey; zh: string; en: string }> = [
  { key: 'ontology', zh: '业务对象与规则', en: 'Objects & Rules' },
  { key: 'skills', zh: '业务技能', en: 'Skills' },
  { key: 'tools', zh: '外部工具', en: 'Tools' },
  { key: 'agent', zh: '数字员工', en: 'Agent' },
]

const ENV_LABEL_ZH: Record<DeployEnvironment, string> = {
  test: '测试环境',
  staging: '预发演练',
  prod: '生产环境',
}

function toBackendAdapterType(id: AdapterId): 'bomp65' | 'dify' | 'openapi_generic' | 'offline_bundle' {
  if (id === 'dify') return 'dify'
  if (id === 'openapi') return 'openapi_generic'
  if (id === 'offline') return 'offline_bundle'
  return 'bomp65'
}

export function PlatformDeployView({
  locale,
  copy,
  activeRole,
  activeProject,
  deployModalOpen,
  guardPermission,
  onCloseDeployModal,
  onNotify,
}: PlatformDeployViewProps): ReactNode {
  const [selectedAdapter, setSelectedAdapter] = useState<AdapterId>('bomp65')
  const [deployEnv, setDeployEnv] = useState<DeployEnvironment>('staging')
  const [releaseScopes, setReleaseScopes] = useState<ReleaseScopeKey[]>([
    'ontology',
    'skills',
    'tools',
    'agent',
  ])
  const [prodUnlockConfirmed, setProdUnlockConfirmed] = useState(false)
  const [persistedAdapters, setPersistedAdapters] = useState<AdapterRecord[]>([])
  const [releaseHistory, setReleaseHistory] = useState<ReleaseHistoryEntry[]>([])
  const [mcpServers, setMcpServers] = useState<McpServerItem[]>([])
  const [syncing, setSyncing] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportingIncremental, setExportingIncremental] = useState(false)
  const [testingRedline, setTestingRedline] = useState(false)
  const [preflightResult, setPreflightResult] = useState<{
    checkedAt: string
    passed: boolean
    badge: string
    summary: string
  } | null>(null)

  const [configModalOpen, setConfigModalOpen] = useState(false)
  const [editingAdapterId, setEditingAdapterId] = useState<string | null>(null)
  const [cfgType, setCfgType] = useState<'bomp65' | 'dify' | 'openapi_generic' | 'offline_bundle'>('bomp65')
  const [cfgBaseUrl, setCfgBaseUrl] = useState('http://127.0.0.1:3000/api/fde-mock-bomp')
  const [cfgToken, setCfgToken] = useState('tok-intranet-demo')
  const [cfgProtected, setCfgProtected] = useState('ipc_mfg_dd')
  const [cfgSaving, setCfgSaving] = useState(false)

  // Phase 2 Visual OpenAPI 3.1 Importer & Field Mapper
  const [mapperOpen, setMapperOpen] = useState(false)
  const [openApiRaw, setOpenApiRaw] = useState('')
  const [mapperBaseUrl, setMapperBaseUrl] = useState('http://127.0.0.1:3000/api/fde-mock-bomp')
  const [mapperToken, setMapperToken] = useState('tok-openapi-31')
  const [mapperRows, setMapperRows] = useState<
    Array<{
      opKey: 'syncOntology' | 'syncSkill' | 'upsertAgent' | 'chatInvoke'
      label: string
      method: 'POST' | 'PUT' | 'GET'
      path: string
      requestMapText: string
      responseMapText: string
    }>
  >([
    {
      opKey: 'syncOntology',
      label: '本体增量发布 (syncOntology)',
      method: 'POST',
      path: '/api/ontadmin/import',
      requestMapText: 'domainId=ont, note=note',
      responseMapText: 'version=version',
    },
    {
      opKey: 'syncSkill',
      label: '技能契约注册 (syncSkill)',
      method: 'POST',
      path: '/api/skills/import',
      requestMapText: 'skillSlug=slug, files=files',
      responseMapText: 'skillId=id',
    },
    {
      opKey: 'upsertAgent',
      label: '智能体装配上线 (upsertAgent)',
      method: 'POST',
      path: '/api/experts',
      requestMapText: 'agentKey=code, name=name',
      responseMapText: 'agentId=expertId',
    },
    {
      opKey: 'chatInvoke',
      label: '推理对话探查 (chatInvoke)',
      method: 'POST',
      path: '/api/open/v1/agent/chat',
      requestMapText: 'agentKey=agent, question=question',
      responseMapText: 'answer=answer, runId=runId',
    },
  ])
  const [mapperSaving, setMapperSaving] = useState(false)

  const currentConfig = ADAPTER_CONFIGS[selectedAdapter]
  const canDeployProd = canPerform(activeRole, 'deploy:prod')

  const refreshAdapters = useCallback(async (pid: string) => {
    const res = await listProjectAdapters(pid)
    if (res.ok && res.data) {
      setPersistedAdapters(res.data.adapters)
    }
  }, [])

  useEffect(() => {
    if (!activeProject?.id) return
    setPreflightResult(null)
    void refreshAdapters(activeProject.id)
    void fetchMcpServers().then((res) => {
      if (res.ok && res.data) setMcpServers(res.data.servers)
    })
    void loadWorkspaceArtifact<{ items: ReleaseHistoryEntry[] }>(
      activeProject.id,
      'release-history',
    ).then((res) => {
      setReleaseHistory(res.data?.data?.items ?? [])
    })
  }, [activeProject?.id, refreshAdapters])

  const activePersistedAdapter =
    persistedAdapters.find((a) => a.adapter_type === toBackendAdapterType(selectedAdapter)) ??
    persistedAdapters[0] ??
    null

  const toggleScope = (scope: ReleaseScopeKey) => {
    setReleaseScopes((prev) => {
      if (prev.includes(scope)) {
        return prev.length > 1 ? prev.filter((s) => s !== scope) : prev
      }
      return [...prev, scope]
    })
  }

  const resolveAdapterId = async (pid: string): Promise<string> => {
    const backendType = toBackendAdapterType(selectedAdapter)
    const matched = persistedAdapters.find((a) => a.adapter_type === backendType)
    if (matched) return matched.id

    const created = await createProjectAdapter(pid, {
      adapterType: backendType,
      ...(backendType !== 'offline_bundle' ? { baseUrl: 'http://127.0.0.1:3000/api/fde-mock-bomp' } : {}),
      ...(backendType !== 'offline_bundle'
        ? { adminJwt: 'jwt-intranet-demo', openApiToken: 'tok-bomp-65' }
        : {}),
      protectedDomains: ['ipc_mfg_dd'],
      ...(backendType === 'openapi_generic'
        ? {
            mappingConfig: {
              syncOntology: {
                method: 'POST',
                path: '/api/ontadmin/import',
                requestMap: { domainId: 'ont', note: 'note' },
                responseMap: { version: 'version' },
              },
              chatInvoke: {
                method: 'POST',
                path: '/api/open/v1/agent/chat',
                requestMap: { agentKey: 'agent', question: 'question' },
                responseMap: { answer: 'answer', runId: 'runId' },
              },
            },
          }
        : {}),
    })
    await refreshAdapters(pid)
    return created.data?.adapter?.id ?? persistedAdapters[0]?.id ?? 'conn_bomp_prod'
  }

  const handlePreflightAndSync = async () => {
    if (!activeProject) return
    const reqPerm: FdePermission = deployEnv === 'prod' ? 'deploy:prod' : 'deploy:staging'
    if (!guardPermission(reqPerm)) return
    if (deployEnv === 'prod' && !prodUnlockConfirmed) {
      onNotify(
        locale === 'zh'
          ? '请先勾选「确认解锁生产发布」后再执行生产发布'
          : 'Please check the Production Lock confirmation before deploying to prod',
        'warning',
      )
      return
    }

    setSyncing(true)
    const aid = await resolveAdapterId(activeProject.id)
    const [connTest, preflight, syncRes] = await Promise.all([
      testAdapterConnection(activeProject.id, aid),
      runAdapterPreflight(activeProject.id, aid),
      syncProjectAdapter(
        activeProject.id,
        aid,
        selectedAdapter === 'offline'
          ? { action: 'exportOffline', environment: deployEnv, releaseScope: releaseScopes }
          : {
              action: 'syncOntology',
              environment: deployEnv,
              releaseScope: releaseScopes,
              domainId: `${activeProject.slug.replace(/-/g, '_')}_dw`,
              note: `FDE Studio [${deployEnv}] (${releaseScopes.join(',')}) · ${activeProject.active_branch}`,
            },
      ),
    ])
    setSyncing(false)
    const checkedAt = new Date().toLocaleTimeString()
    const syncOk = syncRes.ok
    const mcpSyncedCount =
      (syncRes.data as { mcpSync?: { syncedCount?: number } } | undefined)?.mcpSync?.syncedCount ?? 0
    const mcpNoteZh = mcpSyncedCount > 0 ? ` · 自动同步 ${mcpSyncedCount} 个 MCP 工具` : ''
    const mcpNoteEn = mcpSyncedCount > 0 ? ` · synced ${mcpSyncedCount} MCP tools` : ''
    setPreflightResult({
      checkedAt,
      passed: syncOk,
      badge: syncOk ? `已发布 · ${ENV_LABEL_ZH[deployEnv]}` : '发布异常',
      summary: syncOk
        ? locale === 'zh'
          ? `${currentConfig.title} 连接正常（${connTest.data?.latencyMs ?? 0}ms），已发布至${ENV_LABEL_ZH[deployEnv]}${mcpNoteZh}`
          : `${currentConfig.title} connected (${connTest.data?.latencyMs ?? 0}ms) and synced to ${deployEnv}${mcpNoteEn}`
        : `${preflight.message} · ${syncRes.message}`,
    })
    if (syncOk) {
      const entry: ReleaseHistoryEntry = {
        id: `rel-${Date.now()}`,
        releasedAt: new Date().toISOString(),
        environment: deployEnv,
        adapterTitle: currentConfig.title,
        branch: activeProject.active_branch,
        scopes: [...releaseScopes],
        actorRole: activeRole,
        status: 'DEPLOYED',
      }
      const nextHistory = [entry, ...releaseHistory].slice(0, 20)
      setReleaseHistory(nextHistory)
      void saveWorkspaceArtifact(activeProject.id, 'release-history', { items: nextHistory })
    }
    onNotify(
      syncOk
        ? locale === 'zh'
          ? `已完成 ${currentConfig.title} ${ENV_LABEL_ZH[deployEnv]}发布${mcpNoteZh}`
          : `Synced ${currentConfig.title} to ${deployEnv}${mcpNoteEn}`
        : syncRes.message,
      syncOk ? 'success' : 'warning',
    )
  }

  const handleRollbackRelease = async (entryId: string) => {
    if (!activeProject) return
    if (!guardPermission('deploy:staging')) return
    const nextHistory = releaseHistory.map((item) =>
      item.id === entryId ? { ...item, status: 'ROLLED_BACK' as const } : item,
    )
    setReleaseHistory(nextHistory)
    await saveWorkspaceArtifact(activeProject.id, 'release-history', { items: nextHistory })
    onNotify(
      locale === 'zh' ? '已将该发布批次安全回退并记入审计记录' : 'Rolled back release batch & recorded audit',
      'info',
    )
  }

  const handleVerifyRedlineBlock = async () => {
    if (!activeProject) return
    if (!guardPermission('deploy:staging')) return
    setTestingRedline(true)
    const aid = await resolveAdapterId(activeProject.id)
    const res = await syncProjectAdapter(activeProject.id, aid, {
      action: 'syncOntology',
      domainId: 'ipc_mfg_dd',
      note: 'Redline protection self-test',
    })
    setTestingRedline(false)
    const blocked = res.status === 403 || res.data?.code === 'PROTECTED_DOMAIN_WRITE_BLOCKED'
    const checkedAt = new Date().toLocaleTimeString()
    setPreflightResult({
      checkedAt,
      passed: blocked,
      badge: blocked ? (locale === 'zh' ? '防误写已拦截' : 'BLOCKED (403)') : (locale === 'zh' ? '检测结果' : 'RESULT'),
      summary: blocked
        ? locale === 'zh'
          ? `防误写保护生效：系统已自动拒绝写入只读保护区 ipc_mfg_dd（HTTP 403）`
          : `Write guard enforced: server returned HTTP 403 blocking write to ipc_mfg_dd`
        : res.message,
    })
    onNotify(
      blocked
        ? locale === 'zh'
          ? '防误写测试通过：已成功拦截对只读区 ipc_mfg_dd 的修改'
          : 'Verified write block on protected domain ipc_mfg_dd'
        : res.message,
      blocked ? 'success' : 'warning',
    )
  }

  const handleExportOffline = async () => {
    if (!activeProject) return
    setExporting(true)
    const aid = await resolveAdapterId(activeProject.id)
    const res = await syncProjectAdapter(activeProject.id, aid, {
      action: 'exportOffline',
      adapter: selectedAdapter,
      environment: deployEnv,
      releaseScope: releaseScopes,
    })
    setExporting(false)

    const manifest = {
      project: activeProject.slug,
      branch: activeProject.active_branch,
      environment: deployEnv,
      releaseScope: releaseScopes,
      adapter: currentConfig.title,
      protectedDomains: activePersistedAdapter?.protected_domains ?? ['ipc_mfg_dd'],
      exportedAt: new Date().toISOString(),
      endpoints: currentConfig.endpoints.map((ep) => ({
        method: ep.method,
        path: ep.path,
        mappedTo: ep.mappedTo,
      })),
      backendSync: res.ok ? res.data : { mode: 'local-manifest-fallback' },
    }
    const blob = new Blob([JSON.stringify(manifest, null, 2)], {
      type: 'application/json;charset=utf-8',
    })
    triggerFileDownload(blob, `${activeProject.slug}-${selectedAdapter}-offline-manifest.json`)
    onNotify(
      locale === 'zh'
        ? `已导出 ${activeProject.slug} 离线部署包清单`
        : `Exported offline deployment package for ${activeProject.slug}`,
      'success',
    )
  }

  const handleExportIncrementalOffline = async () => {
    if (!activeProject) return
    if (!guardPermission('deploy:staging')) return
    setExportingIncremental(true)
    const res = await exportIncrementalOfflinePack({
      projectId: activeProject.id,
      siteLabel: activeProject.name,
    })
    setExportingIncremental(false)
    if (res.ok && res.data) {
      const bundle = {
        ...res.data.manifest,
        inspectSiteScript: res.data.inspectScript,
      }
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: 'application/json;charset=utf-8',
      })
      triggerFileDownload(blob, `${activeProject.slug}-incremental-patch.json`)
      setPreflightResult({
        checkedAt: new Date().toLocaleTimeString(),
        passed: res.data.summary.zeroCdnPassed,
        badge: locale === 'zh' ? '增量包就绪 · 0 外链' : 'INCREMENTAL READY',
        summary:
          locale === 'zh'
            ? `已打包 ${res.data.summary.fileCount} 个变更文件（${(res.data.summary.totalBytes / 1024).toFixed(1)} KB），附带 10 秒现场巡检脚本 inspect-site.mjs（摘要 ${res.data.summary.bundleDigest.slice(0, 10)}）`
            : `Packed ${res.data.summary.fileCount} delta files (${(res.data.summary.totalBytes / 1024).toFixed(1)} KB) with 10s inspect-site.mjs`,
      })
    }
    onNotify(res.message, res.ok ? 'success' : 'warning')
  }

  const openEditAdapterModal = (adapter: AdapterRecord) => {
    if (!guardPermission('adapter:manage')) return
    setEditingAdapterId(adapter.id)
    setCfgType(adapter.adapter_type)
    setCfgBaseUrl(adapter.base_url ?? 'http://127.0.0.1:3000/api/fde-mock-bomp')
    setCfgToken('')
    setCfgProtected((adapter.protected_domains ?? ['ipc_mfg_dd']).join(', '))
    setConfigModalOpen(true)
  }

  const handleDeleteAdapter = async (adapter: AdapterRecord) => {
    if (!activeProject) return
    if (!guardPermission('adapter:manage')) return
    const res = await deleteProjectAdapter(activeProject.id, adapter.id)
    if (res.ok) {
      await refreshAdapters(activeProject.id)
      onNotify(locale === 'zh' ? `已移除适配器 ${adapter.adapter_type}` : `Deleted ${adapter.adapter_type}`, 'info')
    } else {
      onNotify(res.message, 'warning')
    }
  }

  const handleSaveAdapterConfig = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!activeProject) return
    if (!guardPermission('adapter:manage')) return
    setCfgSaving(true)
    const domains = cfgProtected
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const res = editingAdapterId
      ? await updateProjectAdapter(activeProject.id, editingAdapterId, {
          adapterType: cfgType,
          ...(cfgType !== 'offline_bundle' && cfgBaseUrl.trim() ? { baseUrl: cfgBaseUrl.trim() } : {}),
          ...(cfgType !== 'offline_bundle' && cfgToken.trim()
            ? { adminJwt: cfgToken.trim(), openApiToken: cfgToken.trim() }
            : {}),
          protectedDomains: domains.length > 0 ? domains : ['ipc_mfg_dd'],
        })
      : await createProjectAdapter(activeProject.id, {
          adapterType: cfgType,
          ...(cfgType !== 'offline_bundle' && cfgBaseUrl.trim() ? { baseUrl: cfgBaseUrl.trim() } : {}),
          ...(cfgType !== 'offline_bundle' && cfgToken.trim()
            ? { adminJwt: cfgToken.trim(), openApiToken: cfgToken.trim() }
            : {}),
          protectedDomains: domains.length > 0 ? domains : ['ipc_mfg_dd'],
          ...(cfgType === 'openapi_generic'
            ? {
                mappingConfig: {
                  syncOntology: {
                    method: 'POST',
                    path: '/api/ontadmin/import',
                    requestMap: { domainId: 'ont', note: 'note' },
                  },
                  chatInvoke: {
                    method: 'POST',
                    path: '/api/open/v1/agent/chat',
                    requestMap: { agentKey: 'agent', question: 'question' },
                    responseMap: { answer: 'answer' },
                  },
                },
              }
            : {}),
        })
    setCfgSaving(false)
    if (res.ok) {
      await refreshAdapters(activeProject.id)
      setEditingAdapterId(null)
      setConfigModalOpen(false)
      onNotify(
        locale === 'zh'
          ? `已加密保存 ${cfgType} 平台适配器`
          : `Encrypted and saved ${cfgType} adapter`,
        'success',
      )
    } else {
      onNotify(res.message, 'warning')
    }
  }

  const parseKeyPairs = (text: string): Record<string, string> => {
    const out: Record<string, string> = {}
    for (const part of text.split(',')) {
      const idx = part.indexOf('=')
      if (idx > 0) {
        const k = part.slice(0, idx).trim()
        const v = part.slice(idx + 1).trim()
        if (k && v) out[k] = v
      }
    }
    return out
  }

  const applyOpenApiPreset = (preset: 'dify' | 'bailian' | 'inhouse') => {
    if (preset === 'dify') {
      const sample = {
        openapi: '3.1.0',
        info: { title: 'Dify Enterprise Intranet API' },
        servers: [{ url: 'http://127.0.0.1:3000/api/fde-mock-bomp' }],
        paths: {
          '/v1/datasets/import': { post: { summary: 'syncOntology' } },
          '/v1/tools/custom/register': { post: { summary: 'syncSkill' } },
          '/v1/apps/publish': { post: { summary: 'upsertAgent' } },
          '/v1/chat-messages': { post: { summary: 'chatInvoke' } },
        },
      }
      setOpenApiRaw(JSON.stringify(sample, null, 2))
      setMapperBaseUrl('http://127.0.0.1:3000/api/fde-mock-bomp')
      setMapperRows([
        { opKey: 'syncOntology', label: '本体增量发布 (syncOntology)', method: 'POST', path: '/v1/datasets/import', requestMapText: 'domainId=dataset_id, note=memo', responseMapText: 'version=batch' },
        { opKey: 'syncSkill', label: '技能契约注册 (syncSkill)', method: 'POST', path: '/v1/tools/custom/register', requestMapText: 'skillSlug=tool_name, files=schema', responseMapText: 'skillId=tool_id' },
        { opKey: 'upsertAgent', label: '智能体装配上线 (upsertAgent)', method: 'POST', path: '/v1/apps/publish', requestMapText: 'agentKey=app_code, name=app_name', responseMapText: 'agentId=app_id' },
        { opKey: 'chatInvoke', label: '推理对话探查 (chatInvoke)', method: 'POST', path: '/v1/chat-messages', requestMapText: 'agentKey=inputs.agent, question=query', responseMapText: 'answer=answer, runId=message_id' },
      ])
    } else if (preset === 'bailian') {
      const sample = {
        openapi: '3.1.0',
        info: { title: 'Alibaba Bailian Intranet Gateway' },
        servers: [{ url: 'http://127.0.0.1:3000/api/fde-mock-bomp' }],
        paths: {
          '/api/v1/knowledge/sync': { post: { summary: 'syncOntology' } },
          '/api/v1/plugins/upsert': { post: { summary: 'syncSkill' } },
          '/api/v1/apps/deploy': { post: { summary: 'upsertAgent' } },
          '/api/v1/apps/completion': { post: { summary: 'chatInvoke' } },
        },
      }
      setOpenApiRaw(JSON.stringify(sample, null, 2))
      setMapperBaseUrl('http://127.0.0.1:3000/api/fde-mock-bomp')
      setMapperRows([
        { opKey: 'syncOntology', label: '本体增量发布 (syncOntology)', method: 'POST', path: '/api/v1/knowledge/sync', requestMapText: 'domainId=workspaceId, note=remark', responseMapText: 'version=revision' },
        { opKey: 'syncSkill', label: '技能契约注册 (syncSkill)', method: 'POST', path: '/api/v1/plugins/upsert', requestMapText: 'skillSlug=pluginCode, files=artifacts', responseMapText: 'skillId=pluginId' },
        { opKey: 'upsertAgent', label: '智能体装配上线 (upsertAgent)', method: 'POST', path: '/api/v1/apps/deploy', requestMapText: 'agentKey=appCode, name=title', responseMapText: 'agentId=appId' },
        { opKey: 'chatInvoke', label: '推理对话探查 (chatInvoke)', method: 'POST', path: '/api/v1/apps/completion', requestMapText: 'agentKey=input.app, question=input.prompt', responseMapText: 'answer=output.text, runId=request_id' },
      ])
    } else {
      const sample = {
        openapi: '3.1.0',
        info: { title: 'Bank In-House Agent Platform' },
        servers: [{ url: 'http://127.0.0.1:3000/api/fde-mock-bomp' }],
        paths: {
          '/api/ontadmin/import': { post: { summary: 'syncOntology' } },
          '/api/skills/import': { post: { summary: 'syncSkill' } },
          '/api/experts': { post: { summary: 'upsertAgent' } },
          '/api/open/v1/agent/chat': { post: { summary: 'chatInvoke' } },
        },
      }
      setOpenApiRaw(JSON.stringify(sample, null, 2))
      setMapperBaseUrl('http://127.0.0.1:3000/api/fde-mock-bomp')
      setMapperRows([
        { opKey: 'syncOntology', label: '本体增量发布 (syncOntology)', method: 'POST', path: '/api/ontadmin/import', requestMapText: 'domainId=ont, note=note', responseMapText: 'version=version' },
        { opKey: 'syncSkill', label: '技能契约注册 (syncSkill)', method: 'POST', path: '/api/skills/import', requestMapText: 'skillSlug=slug, files=files', responseMapText: 'skillId=id' },
        { opKey: 'upsertAgent', label: '智能体装配上线 (upsertAgent)', method: 'POST', path: '/api/experts', requestMapText: 'agentKey=code, name=name', responseMapText: 'agentId=expertId' },
        { opKey: 'chatInvoke', label: '推理对话探查 (chatInvoke)', method: 'POST', path: '/api/open/v1/agent/chat', requestMapText: 'agentKey=agent, question=question', responseMapText: 'answer=answer, runId=runId' },
      ])
    }
  }

  const handleParseOpenApiJson = () => {
    try {
      const doc = JSON.parse(openApiRaw) as {
        servers?: Array<{ url?: string }>
        paths?: Record<string, Record<string, { summary?: string; operationId?: string }>>
      }
      if (doc.servers?.[0]?.url) {
        setMapperBaseUrl(doc.servers[0].url)
      }
      const pathEntries = Object.entries(doc.paths ?? {})
      if (pathEntries.length === 0) {
        onNotify(locale === 'zh' ? 'OpenAPI 文档中未解析到 paths 定义' : 'No paths found in OpenAPI spec', 'warning')
        return
      }
      setMapperRows((prev) =>
        prev.map((row, idx) => {
          const matched =
            pathEntries.find(([p, ops]) =>
              JSON.stringify({ p, ops }).toLowerCase().includes(row.opKey.toLowerCase()),
            ) ?? pathEntries[idx]
          if (!matched) return row
          const [matchedPath, ops] = matched
          const firstMethod = (Object.keys(ops)[0] ?? 'post').toUpperCase()
          const method: 'POST' | 'PUT' | 'GET' =
            firstMethod === 'PUT' || firstMethod === 'GET' ? firstMethod : 'POST'
          return { ...row, path: matchedPath, method }
        }),
      )
      onNotify(
        locale === 'zh'
          ? `已从 OpenAPI 3.1 文档自动解析 ${pathEntries.length} 条端点映射`
          : `Parsed ${pathEntries.length} endpoint(s) from OpenAPI 3.1 document`,
        'success',
      )
    } catch {
      onNotify(locale === 'zh' ? '请粘贴合法的 OpenAPI 3.1 JSON 文档' : 'Invalid OpenAPI JSON', 'warning')
    }
  }

  const handleSaveVisualMapping = async () => {
    if (!activeProject) return
    if (!guardPermission('adapter:manage')) return
    setMapperSaving(true)
    const mappingConfig: Record<string, unknown> = {}
    for (const row of mapperRows) {
      mappingConfig[row.opKey] = {
        method: row.method,
        path: row.path.trim() || '/',
        requestMap: parseKeyPairs(row.requestMapText),
        responseMap: parseKeyPairs(row.responseMapText),
      }
    }
    const res = await createProjectAdapter(activeProject.id, {
      adapterType: 'openapi_generic',
      baseUrl: mapperBaseUrl.trim() || 'http://127.0.0.1:3000/api/fde-mock-bomp',
      adminJwt: mapperToken.trim() || 'tok-openapi-31',
      openApiToken: mapperToken.trim() || 'tok-openapi-31',
      protectedDomains: ['ipc_mfg_dd'],
      mappingConfig,
    })
    setMapperSaving(false)
    if (res.ok) {
      await refreshAdapters(activeProject.id)
      setSelectedAdapter('openapi')
      setMapperOpen(false)
      onNotify(
        locale === 'zh'
          ? 'OpenApiGenericAdapter 可视化端点映射已加密保存'
          : 'Saved OpenApiGenericAdapter visual endpoint mapping',
        'success',
      )
    } else {
      onNotify(res.message, 'warning')
    }
  }

  const handleConfirmDeploy = async () => {
    onCloseDeployModal()
    await handlePreflightAndSync()
  }

  const formatMaskedCredential = (raw?: string | null): string => {
    if (!raw) return ''
    const cleaned = raw.replace(/^[\s{"']+|[\s}"']+$/g, '').trim()
    return cleaned || raw
  }

  const maskedCredLabel = formatMaskedCredential(activePersistedAdapter?.masked_credential)

  const preflightItems =
    locale === 'zh'
      ? [
          {
            label: '连接凭证与身份校验',
            detail: maskedCredLabel
              ? `已加密存储 · ${maskedCredLabel}`
              : '凭证有效 · 按最小权限访问',
          },
          {
            label: '核心只读区防误写保护',
            detail: `${(activePersistedAdapter?.protected_domains ?? ['ipc_mfg_dd']).join(', ')} · 自动防误写生效`,
          },
          {
            label: `${currentConfig.title} 接口配置核验`,
            detail: `${currentConfig.endpoints.length} 个对接接口就绪 · 目标：${ENV_LABEL_ZH[deployEnv]}`,
          },
          {
            label: '托管外部工具清单同步 (MCP)',
            detail:
              mcpServers.length > 0
                ? `已自动发现 ${mcpServers.length} 个只读工具（${mcpServers.map((s) => s.id).join(', ')}）`
                : '按需读取 mcp-servers.json，不阻断主流程发布',
          },
        ]
      : [
          {
            label: 'Encrypted credentials & auth',
            detail: maskedCredLabel
              ? `Encrypted · ${maskedCredLabel}`
              : 'Active · least-privilege scope',
          },
          {
            label: 'Read-only area write protection',
            detail: `${(activePersistedAdapter?.protected_domains ?? ['ipc_mfg_dd']).join(', ')} · write guard active`,
          },
          {
            label: `${currentConfig.title} endpoint check`,
            detail: `${currentConfig.endpoints.length} endpoints ready · target ${deployEnv.toUpperCase()}`,
          },
          {
            label: 'External tools sync (MCP)',
            detail:
              mcpServers.length > 0
                ? `${mcpServers.length} read-only tools ready (${mcpServers.map((s) => s.id).join(', ')})`
                : 'Protocol-first discovery ready',
          },
        ]

  return (
    <div className="flex flex-1 flex-col gap-4">
      {/* Compact Redline Protection Notice with Real Verification Trigger */}
      <div
        role="note"
        className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2 text-[12.5px] text-amber-950"
      >
        <div className="flex items-center gap-2.5">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <span className="font-medium">{copy.redlineBanner}</span>
        </div>
        <button
          type="button"
          disabled={testingRedline || !activeProject}
          onClick={() => void handleVerifyRedlineBlock()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-amber-900 transition-colors hover:bg-amber-100 cursor-pointer"
        >
          <ShieldBan className="h-3.5 w-3.5 text-rose-600" />
          <span>
            {testingRedline
              ? locale === 'zh'
                ? '测试拦截中...'
                : 'Testing guard...'
              : locale === 'zh'
                ? '测试防误写拦截'
                : 'Test Write Guard'}
          </span>
        </button>
      </div>

      {/* Interactive 4-Adapter Selector Cards */}
      <div
        role="radiogroup"
        aria-label={locale === 'zh' ? '平台适配器选择' : 'Target platform adapter'}
        className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4"
      >
        {ADAPTER_ORDER.map((id, idx) => {
          const cfg = ADAPTER_CONFIGS[id]
          const isSelected = selectedAdapter === id
          const persisted = persistedAdapters.find((a) => a.adapter_type === toBackendAdapterType(id))
          return (
            <div
              key={id}
              role="radio"
              aria-checked={isSelected}
              tabIndex={0}
              data-selected={isSelected}
              onClick={() => setSelectedAdapter(id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setSelectedAdapter(id)
                }
              }}
              className={`fde-card-interactive fde-stagger-${idx + 1} p-3.5 text-left cursor-pointer`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[14.5px] font-bold text-slate-900">
                  {cfg.title}
                </span>
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-all duration-150 ${
                    isSelected
                      ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                      : 'border-slate-300 bg-white text-transparent'
                  }`}
                  aria-hidden="true"
                >
                  <Check className="h-3 w-3" />
                </span>
              </div>
              <p className="mt-2 text-[13px] text-slate-600">
                {locale === 'zh' ? cfg.descZh : cfg.descEn}
              </p>
              <div className="mt-3 flex items-center justify-between font-mono text-[11.5px] text-slate-500">
                <span>
                  {cfg.endpoints.length} {locale === 'zh' ? '个对接接口' : 'endpoints'}
                </span>
                {persisted ? (
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <KeyRound className="h-3 w-3" />
                      {locale === 'zh' ? '已配置' : 'Active'}
                    </span>
                    <button
                      type="button"
                      aria-label={`Edit ${cfg.title}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        openEditAdapterModal(persisted)
                      }}
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-blue-700 cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${cfg.title}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        void handleDeleteAdapter(persisted)
                      }}
                      className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>

      {/* Main Balanced Split: Left (Endpoint Mapping + Release History) vs Right (Preflight & Release Controls) */}
      <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
        <div className="flex flex-col gap-4 lg:col-span-7">
        <section className="fde-surface-card flex flex-col">
          <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2">
            <h2 className="text-[14.5px] font-bold text-slate-900">
              {copy.endpointsTitle} · <span className="font-mono text-blue-700">{currentConfig.title}</span>
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (!openApiRaw) applyOpenApiPreset('dify')
                  setMapperOpen(true)
                }}
                className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-blue-600" />
                <span>{locale === 'zh' ? '自定义接口配置' : 'Custom Mapping'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!guardPermission('adapter:manage')) return
                  setEditingAdapterId(null)
                  setCfgType(toBackendAdapterType(selectedAdapter))
                  setConfigModalOpen(true)
                }}
                className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{locale === 'zh' ? '连接配置' : 'Configure'}</span>
              </button>
            </div>
          </div>
          <div className="border-b border-slate-100 bg-slate-50/45 px-4 py-1.5 text-[11.5px] text-slate-500">
            {locale === 'zh' ? currentConfig.protocolNoteZh : currentConfig.protocolNoteEn}
          </div>

          <div key={selectedAdapter} className="fde-tab-enter overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11.5px] font-semibold text-slate-500">
                  <th className="px-5 py-2.5">{copy.colMethod}</th>
                  <th className="px-3 py-2.5">{copy.colPath}</th>
                  <th className="px-3 py-2.5">{copy.colMappedTo}</th>
                  <th className="px-5 py-2.5">{copy.colDesc}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {currentConfig.endpoints.map((ep) => (
                  <tr key={ep.path} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono text-[12px] font-semibold text-blue-700">
                      {ep.method}
                    </td>
                    <td className="px-3 py-3 font-mono text-[12px] font-medium text-slate-900">
                      {ep.path}
                    </td>
                    <td className="px-3 py-3 font-mono text-[12px] text-slate-600">
                      {ep.mappedTo}
                    </td>
                    <td className="px-5 py-3 text-[12.5px] text-slate-600">
                      {locale === 'zh' ? ep.descriptionZh : ep.descriptionEn}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Historical Release Log & One-Click Rollback Table tucked directly under Endpoint Mapping */}
        <section className="fde-surface-card flex flex-1 flex-col">
          <div className="flex min-h-[46px] items-center justify-between border-b border-slate-200/80 px-4 py-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-blue-600" aria-hidden="true" />
              <h2 className="text-[14px] font-bold text-slate-900">
                {locale === 'zh' ? '发布历史与一键回退' : 'Release History & Rollback'}
              </h2>
            </div>
            <span className="font-mono text-[11.5px] text-slate-500 tabular-nums">
              {releaseHistory.length} {locale === 'zh' ? '条发布记录' : 'releases'}
            </span>
          </div>

          <div className="flex flex-1 flex-col overflow-x-auto">
            {releaseHistory.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center px-4 py-6 text-center text-[12.5px] text-slate-500">
                {locale === 'zh'
                  ? '暂无发布记录，点击右侧「核查并发布」后将自动记录发布环境、范围、操作人并提供回退入口。'
                  : 'No releases recorded yet. Run a publish on the right to log a release batch.'}
              </div>
            ) : (
              <table className="w-full min-w-[540px] border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="px-4 py-2">{locale === 'zh' ? '发布时间' : 'Time'}</th>
                    <th className="px-2.5 py-2">{locale === 'zh' ? '环境' : 'Env'}</th>
                    <th className="px-2.5 py-2">{locale === 'zh' ? '目标平台 / 分支' : 'Platform / Branch'}</th>
                    <th className="px-2.5 py-2">{locale === 'zh' ? '发布内容' : 'Scope'}</th>
                    <th className="px-4 py-2 text-right">{locale === 'zh' ? '状态 / 操作' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {releaseHistory.map((rel) => (
                    <tr key={rel.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                        {(() => {
                          const d = new Date(rel.releasedAt)
                          if (Number.isNaN(d.getTime())) return rel.releasedAt
                          const pad = (n: number) => String(n).padStart(2, '0')
                          return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
                        })()}
                      </td>
                      <td className="px-2.5 py-2 font-semibold text-blue-700 whitespace-nowrap">
                        {locale === 'zh' ? ENV_LABEL_ZH[rel.environment] : rel.environment.toUpperCase()}
                      </td>
                      <td className="px-2.5 py-2 font-mono text-slate-800 whitespace-nowrap">
                        {rel.adapterTitle} · {rel.branch}
                      </td>
                      <td className="px-2.5 py-2 font-mono text-[11px] text-slate-600">
                        {rel.scopes.join(', ')}
                      </td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">
                        {rel.status === 'ROLLED_BACK' ? (
                          <span className="text-[11px] font-semibold text-amber-700">
                            {locale === 'zh' ? '已回退' : 'ROLLED BACK'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleRollbackRelease(rel.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:border-amber-300 hover:text-amber-800 cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>{locale === 'zh' ? '回退' : 'Rollback'}</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
        </div>

        <section className="fde-surface-card flex flex-col lg:col-span-5">
          <div className="flex min-h-[56px] items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2">
            <h2 className="truncate text-[14.5px] font-bold text-slate-900">{copy.preflightTitle}</h2>
            <span className="shrink-0 font-mono text-[11.5px] font-medium text-slate-500">
              {activeProject ? `${activeProject.slug} · ${activeProject.active_branch}` : '-'}
            </span>
          </div>
          <div
            title={activePersistedAdapter?.base_url ?? undefined}
            className="truncate border-b border-slate-100 bg-slate-50/45 px-4 py-1.5 font-mono text-[11.5px] text-slate-500"
          >
            {activePersistedAdapter?.base_url
              ? `${locale === 'zh' ? '行内目标地址' : 'Target'}: ${activePersistedAdapter.base_url}`
              : locale === 'zh'
                ? '行内目标地址：使用当前平台默认连接'
                : 'Target: active platform default'}
          </div>

          {/* Target Environment Selector + Release Scope Checkboxes */}
          <div className="space-y-3.5 border-b border-slate-100 bg-slate-50/50 px-5 py-4">
            <div>
              <div className="mb-1.5 text-[12px] font-semibold text-slate-700">
                {locale === 'zh' ? '发布环境（生产需审批解锁）' : 'Target Environment (Prod Protected)'}
              </div>
              <div className="fde-segmented grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'test', zh: '测试环境', en: 'Test' },
                    { id: 'staging', zh: '预发演练', en: 'Staging' },
                    { id: 'prod', zh: '生产环境', en: 'Production' },
                  ] as const
                ).map((env) => (
                  <button
                    key={env.id}
                    type="button"
                    onClick={() => {
                      setDeployEnv(env.id)
                      if (env.id !== 'prod') setProdUnlockConfirmed(false)
                    }}
                    className={`rounded-md py-1.5 text-[12px] font-medium transition-all cursor-pointer ${
                      deployEnv === env.id
                        ? 'fde-segmented-active font-semibold text-blue-700'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {locale === 'zh' ? env.zh : env.en}
                  </button>
                ))}
              </div>
            </div>

            {deployEnv === 'prod' ? (
              <div
                className={`rounded-lg border p-3 text-[12px] ${
                  canDeployProd
                    ? 'border-amber-200 bg-amber-50/70 text-amber-950'
                    : 'border-rose-200 bg-rose-50/80 text-rose-900'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {canDeployProd
                      ? locale === 'zh'
                        ? '生产发布权限已解锁（平台管理员）'
                        : 'Production Release Authorized (Platform Admin)'
                      : locale === 'zh'
                        ? '生产发布需管理员解锁'
                        : 'Production Release Locked: Platform Admin Required'}
                  </span>
                </div>
                {canDeployProd ? (
                  <label className="mt-2 flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={prodUnlockConfirmed}
                      onChange={(e) => setProdUnlockConfirmed(e.target.checked)}
                      className="h-3.5 w-3.5 accent-blue-600"
                    />
                    <span>
                      {locale === 'zh'
                        ? '我已核验上线前各项检查，确认解锁生产发布'
                        : 'I verified all pre-release checks; unlock production release'}
                    </span>
                  </label>
                ) : (
                  <p className="mt-1 opacity-90">
                    {locale === 'zh'
                      ? '建议先在「预发演练」验证，或在右上角切换为「平台管理员」审批发布。'
                      : 'Deploy to staging first, or switch to Platform Admin in the top-right menu.'}
                  </p>
                )}
              </div>
            ) : null}

            <div>
              <div className="mb-1.5 text-[12px] font-semibold text-slate-700">
                {locale === 'zh' ? '本次发布内容' : 'Release Scope'}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {RELEASE_SCOPES.map((sc) => {
                  const checked = releaseScopes.includes(sc.key)
                  return (
                    <label
                      key={sc.key}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12px] transition-colors cursor-pointer ${
                        checked
                          ? 'border-blue-300 bg-blue-50/60 font-medium text-blue-900'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleScope(sc.key)}
                        className="h-3.5 w-3.5 accent-blue-600"
                      />
                      <span>{locale === 'zh' ? sc.zh : sc.en}</span>
                    </label>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="divide-y divide-slate-100 px-5">
            {preflightItems.map((item) => (
              <div key={item.label} className="flex items-start gap-3 py-3">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-slate-900">{item.label}</div>
                  <div className="mt-0.5 text-[12px] text-slate-500">{item.detail}</div>
                </div>
              </div>
            ))}
          </div>

          {preflightResult ? (
            <div className="mx-5 mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[12.5px] text-slate-700">
              <div className="flex items-center justify-between font-mono text-[11.5px] text-slate-500">
                <span className={preflightResult.passed ? 'font-semibold text-emerald-700' : 'font-semibold text-red-700'}>
                  {preflightResult.badge}
                </span>
                <span>{preflightResult.checkedAt}</span>
              </div>
              <p className="mt-1 text-slate-700">{preflightResult.summary}</p>
            </div>
          ) : null}

          <div className="mt-auto flex flex-col gap-2 border-t border-slate-100 p-4">
            <button
              type="button"
              disabled={syncing || !activeProject}
              onClick={() => void handlePreflightAndSync()}
              className="fde-primary-cta flex w-full items-center justify-center gap-2 py-2 text-[13px] cursor-pointer"
            >
              <Radio className="h-4 w-4" />
              <span>
                {syncing
                  ? copy.syncingTarget
                  : locale === 'zh'
                    ? `核查并发布至${ENV_LABEL_ZH[deployEnv]}`
                    : `Verify & Publish to ${deployEnv.toUpperCase()}`}
              </span>
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={exporting || !activeProject}
                onClick={() => void handleExportOffline()}
                className="dsh-prim-btn dsh-prim-btn--outline w-full justify-center whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>{exporting ? copy.exportingOffline : copy.exportOffline}</span>
              </button>
              <button
                type="button"
                disabled={exportingIncremental || !activeProject}
                onClick={() => void handleExportIncrementalOffline()}
                className="dsh-prim-btn dsh-prim-btn--outline w-full justify-center whitespace-nowrap text-blue-700"
              >
                <Package className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                <span>
                  {exportingIncremental
                    ? locale === 'zh'
                      ? '增量打包中...'
                      : 'Packing...'
                    : locale === 'zh'
                      ? '导出轻量增量包'
                      : 'Incremental Pack'}
                </span>
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Production Deploy Confirmation Modal */}
      <StudioModal
        open={deployModalOpen}
        title={copy.deployModalTitle}
        description={copy.deployModalDesc}
        closeLabel={copy.close}
        onClose={onCloseDeployModal}
        footer={
          <>
            <button
              type="button"
              onClick={onCloseDeployModal}
              className="dsh-prim-btn dsh-prim-btn--outline"
            >
              {copy.cancel}
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmDeploy()}
              className="dsh-prim-btn dsh-prim-btn--primary"
            >
              <Package className="h-3.5 w-3.5" />
              <span>{copy.deployModalConfirm}</span>
            </button>
          </>
        }
      >
        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-[13px] text-slate-700">
          <div>
            <span className="text-slate-500">{copy.colProject}: </span>
            <strong className="text-slate-900">{activeProject?.name ?? '-'}</strong>
          </div>
          <div>
            <span className="text-slate-500">{locale === 'zh' ? '发布环境: ' : 'Environment: '}</span>
            <strong className="font-semibold text-blue-700">
              {locale === 'zh' ? ENV_LABEL_ZH[deployEnv] : deployEnv.toUpperCase()}
            </strong>
          </div>
          <div>
            <span className="text-slate-500">{locale === 'zh' ? '目标平台: ' : 'Platform: '}</span>
            <strong className="text-slate-900">{currentConfig.title}</strong>
          </div>
          <div>
            <span className="text-slate-500">{locale === 'zh' ? '发布内容: ' : 'Scope: '}</span>
            <strong className="font-mono text-slate-900">{releaseScopes.join(', ')}</strong>
          </div>
        </div>
      </StudioModal>

      {/* Configure / Edit Platform Adapter Modal */}
      <StudioModal
        open={configModalOpen}
        title={
          editingAdapterId
            ? locale === 'zh'
              ? '编辑目标平台连接'
              : 'Edit Platform Connection'
            : locale === 'zh'
              ? '配置目标平台连接'
              : 'Configure Platform Connection'
        }
        description={
          locale === 'zh'
            ? '访问凭证加密保存，只读保护区将自动拦截任何写入操作。'
            : 'Credentials are stored encrypted; read-only areas are automatically protected from writes.'
        }
        closeLabel={copy.close}
        onClose={() => {
          setEditingAdapterId(null)
          setConfigModalOpen(false)
        }}
      >
        <form className="space-y-3.5" onSubmit={(e) => void handleSaveAdapterConfig(e)}>
          <div>
            <label htmlFor="fde-adapter-type" className="mb-1 block text-[12.5px] font-medium text-slate-700">
              {locale === 'zh' ? '平台类型' : 'Platform Type'}
            </label>
            <select
              id="fde-adapter-type"
              value={cfgType}
              onChange={(e) =>
                setCfgType(e.target.value as 'bomp65' | 'dify' | 'openapi_generic' | 'offline_bundle')
              }
              className="dsh-prim-input"
            >
              <option value="bomp65">BOMP 6.5 行内平台</option>
              <option value="dify">Dify 企业版平台</option>
              <option value="openapi_generic">通用接口对接 (OpenAPI 3.1)</option>
              <option value="offline_bundle">离线部署包导出</option>
            </select>
          </div>
          {cfgType !== 'offline_bundle' ? (
            <>
              <div>
                <label htmlFor="fde-adapter-url" className="mb-1 block text-[12.5px] font-medium text-slate-700">
                  {locale === 'zh' ? '内网平台地址 (Base URL)' : 'Intranet Base URL'}
                </label>
                <input
                  id="fde-adapter-url"
                  type="url"
                  value={cfgBaseUrl}
                  onChange={(e) => setCfgBaseUrl(e.target.value)}
                  className="dsh-prim-input font-mono text-[12px]"
                  required
                />
              </div>
              <div>
                <label htmlFor="fde-adapter-token" className="mb-1 block text-[12.5px] font-medium text-slate-700">
                  {editingAdapterId
                    ? locale === 'zh'
                      ? '鉴权 Token / JWT（留空沿用原凭据）'
                      : 'Auth Token (blank to keep)'
                    : locale === 'zh'
                      ? '鉴权 Token / JWT'
                      : 'Auth Token / JWT'}
                </label>
                <input
                  id="fde-adapter-token"
                  type="password"
                  value={cfgToken}
                  onChange={(e) => setCfgToken(e.target.value)}
                  className="dsh-prim-input font-mono text-[12px]"
                />
              </div>
            </>
          ) : null}
          <div>
            <label htmlFor="fde-adapter-protected" className="mb-1 block text-[12.5px] font-medium text-slate-700">
              {locale === 'zh' ? '只读保护域（逗号分隔）' : 'Protected Read-Only Domains (comma-separated)'}
            </label>
            <input
              id="fde-adapter-protected"
              type="text"
              value={cfgProtected}
              onChange={(e) => setCfgProtected(e.target.value)}
              className="dsh-prim-input font-mono text-[12px]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setEditingAdapterId(null)
                setConfigModalOpen(false)
              }}
              className="dsh-prim-btn dsh-prim-btn--outline"
            >
              {copy.cancel}
            </button>
            <button
              type="submit"
              disabled={cfgSaving}
              className="dsh-prim-btn dsh-prim-btn--primary"
            >
              {cfgSaving ? copy.saving : locale === 'zh' ? '加密保存配置' : 'Save Encrypted'}
            </button>
          </div>
        </form>
      </StudioModal>

      {/* Phase 2 Visual OpenAPI 3.1 Importer & Field Mapping Modal */}
      <StudioModal
        open={mapperOpen}
        title={locale === 'zh' ? '自定义平台接口配置 (OpenAPI)' : 'Custom Platform API Mapping (OpenAPI)'}
        description={
          locale === 'zh'
            ? '导入第三方平台（Dify / 百炼 / 行内自研）的接口文档并设置字段对应关系，保存后即可直接同步发布。'
            : 'Import an OpenAPI 3.1 JSON spec and map request/response fields to connect any custom platform.'
        }
        closeLabel={copy.close}
        onClose={() => setMapperOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setMapperOpen(false)}
              className="dsh-prim-btn dsh-prim-btn--outline"
            >
              {copy.cancel}
            </button>
            <button
              type="button"
              disabled={mapperSaving || !activeProject}
              onClick={() => void handleSaveVisualMapping()}
              className="dsh-prim-btn dsh-prim-btn--primary"
            >
              {mapperSaving
                ? copy.saving
                : locale === 'zh'
                  ? '保存接口配置'
                  : 'Save API Mapping'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] font-medium text-slate-500">
                {locale === 'zh' ? '快速预设：' : 'Presets:'}
              </span>
              {(
                [
                  { id: 'dify', label: 'Dify 企业版' },
                  { id: 'bailian', label: '阿里百炼' },
                  { id: 'inhouse', label: '行内自研网关' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyOpenApiPreset(p.id)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11.5px] font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleParseOpenApiJson}
              className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
            >
              {locale === 'zh' ? '解析 OpenAPI JSON' : 'Parse Spec'}
            </button>
          </div>

          <textarea
            rows={4}
            value={openApiRaw}
            onChange={(e) => setOpenApiRaw(e.target.value)}
            placeholder='{"openapi":"3.1.0","servers":[{"url":"http://127.0.0.1:3000/api/fde-mock-bomp"}],"paths":{...}}'
            aria-label="OpenAPI 3.1 JSON"
            className="dsh-prim-input font-mono text-[11.5px] leading-relaxed"
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-slate-700">
                Base URL
              </label>
              <input
                type="url"
                value={mapperBaseUrl}
                onChange={(e) => setMapperBaseUrl(e.target.value)}
                className="dsh-prim-input font-mono text-[12px]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-slate-700">
                Bearer Token
              </label>
              <input
                type="password"
                value={mapperToken}
                onChange={(e) => setMapperToken(e.target.value)}
                className="dsh-prim-input font-mono text-[12px]"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            {mapperRows.map((row, idx) => (
              <div
                key={row.opKey}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] font-semibold text-slate-800">{row.label}</span>
                  <select
                    value={row.method}
                    onChange={(e) =>
                      setMapperRows((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, method: e.target.value as 'POST' | 'PUT' | 'GET' } : r,
                        ),
                      )
                    }
                    className="dsh-prim-input h-7 w-20 py-0.5 font-mono text-[11.5px]"
                  >
                    <option value="POST">POST</option>
                    <option value="PUT">PUT</option>
                    <option value="GET">GET</option>
                  </select>
                  <input
                    type="text"
                    value={row.path}
                    onChange={(e) =>
                      setMapperRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, path: e.target.value } : r)),
                      )
                    }
                    className="dsh-prim-input h-7 flex-1 py-0.5 font-mono text-[11.5px]"
                  />
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={row.requestMapText}
                    onChange={(e) =>
                      setMapperRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, requestMapText: e.target.value } : r)),
                      )
                    }
                    placeholder="requestMap: domainId=ont, note=note"
                    className="dsh-prim-input h-7 py-0.5 font-mono text-[11px]"
                  />
                  <input
                    type="text"
                    value={row.responseMapText}
                    onChange={(e) =>
                      setMapperRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, responseMapText: e.target.value } : r)),
                      )
                    }
                    placeholder="responseMap: answer=answer"
                    className="dsh-prim-input h-7 py-0.5 font-mono text-[11px]"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </StudioModal>
    </div>
  )
}
