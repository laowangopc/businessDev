import {
  apiRequest,
  type AdapterRecord,
  type LlmProfileRecord,
  type LlmRouteDecisionPayload,
  type ProjectRecord,
  type StagingDiffRecord,
  type WorkbenchSummaryPayload,
} from './fde.ts'

export interface BridgeResult<T = unknown> {
  ok: boolean
  status?: number
  message: string
  data: T | null
}

export async function loadStudioBootstrap(): Promise<
  BridgeResult<{ projects: ProjectRecord[]; profiles: LlmProfileRecord[] }>
> {
  const [pRes, lRes] = await Promise.all([
    apiRequest<{ projects: ProjectRecord[] }>('/projects'),
    apiRequest<{ profiles: LlmProfileRecord[] }>('/llm-profiles'),
  ])
  if (!pRes.ok && !lRes.ok) {
    return {
      ok: false,
      message: pRes.error ?? lRes.error ?? '无法连接后端服务',
      data: null,
    }
  }
  return {
    ok: true,
    message: '已同步后端工作区与内网算力状态',
    data: {
      projects: pRes.data?.projects ?? [],
      profiles: lRes.data?.profiles ?? [],
    },
  }
}

export async function createStudioProject(
  slug: string,
  name: string,
  idempotencyKey?: string,
): Promise<BridgeResult> {
  const res = await apiRequest('/projects', {
    method: 'POST',
    body: { slug, name },
    ...(idempotencyKey ? { idempotencyKey } : {}),
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? `项目 ${name} 已初始化` : (res.error ?? '项目初始化失败'),
    data: res.data,
  }
}

export async function checkoutStudioBranch(
  pid: string,
  name: string,
  createIfMissing = true,
): Promise<BridgeResult<{ branch?: { name: string; commitSha: string }; project?: ProjectRecord }>> {
  const res = await apiRequest<{ branch?: { name: string; commitSha: string }; project?: ProjectRecord }>(
    `/projects/${encodeURIComponent(pid)}/branches/checkout`,
    { method: 'POST', body: { name, createIfMissing } },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? `已切换至 Git 分支 ${name}` : (res.error ?? '分支切换失败'),
    data: res.data,
  }
}

export async function createStudioLlmProfile(input: {
  name: string
  role: 'reasoning' | 'fast_tool' | 'embedding'
  provider: 'openai_compat' | 'vllm' | 'ollama' | 'deepseek' | 'qwen'
  baseUrl: string
  modelName: string
  apiKey: string
  idempotencyKey?: string
}): Promise<BridgeResult<{ profile?: LlmProfileRecord }>> {
  const { idempotencyKey, ...payload } = input
  const res = await apiRequest<{ profile?: LlmProfileRecord }>('/llm-profiles', {
    method: 'POST',
    body: payload,
    ...(idempotencyKey ? { idempotencyKey } : {}),
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? `已加密保存内网算力 ${input.name}` : (res.error ?? '算力配置创建失败'),
    data: res.data,
  }
}

export async function probeStudioLlm(profileId: string): Promise<BridgeResult> {
  const res = await apiRequest(`/llm-profiles/${encodeURIComponent(profileId)}/probe`, {
    method: 'POST',
    body: { timeoutMs: 3000 },
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '3 秒内网协议探针已完成' : (res.error ?? '探针执行失败'),
    data: res.data,
  }
}

export async function routeStudioLlm(
  task: 'tool_execution' | 'interview_spec' | 'ontology_draft' | 'tacit_rule_extraction',
): Promise<BridgeResult<LlmRouteDecisionPayload>> {
  const res = await apiRequest<LlmRouteDecisionPayload>('/llm-profiles/route', {
    method: 'POST',
    body: { task },
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? (res.data?.reason ?? '分流路由完成') : (res.error ?? '未找到可用路由模型'),
    data: res.data,
  }
}

export async function runOntologyLint(pid: string, domainId?: string): Promise<BridgeResult> {
  const res = await apiRequest(`/projects/${encodeURIComponent(pid)}/ontology/lint`, {
    method: 'POST',
    body: { domainId },
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '本体健康度校验已执行' : (res.error ?? '本体校验失败'),
    data: res.data,
  }
}

export async function runOntologySandbox(pid: string, domainId?: string): Promise<BridgeResult> {
  const res = await apiRequest(`/projects/${encodeURIComponent(pid)}/ontology/sandbox-run`, {
    method: 'POST',
    body: { domainId },
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '三值规则沙箱已执行' : (res.error ?? '沙箱执行失败'),
    data: res.data,
  }
}

export async function runOntologyGenRecipes(
  pid: string,
  domainId: string,
): Promise<BridgeResult<{ yaml?: string; objects?: unknown[] }>> {
  const res = await apiRequest<{ yaml?: string; objects?: unknown[] }>(
    `/projects/${encodeURIComponent(pid)}/ontology/gen-recipes`,
    {
      method: 'POST',
      body: { domainId },
    },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? `已生成 ${domainId} 的 query-recipes.yaml` : (res.error ?? '生成配方失败'),
    data: res.data,
  }
}

export async function runSkillConverge(pid: string): Promise<BridgeResult> {
  const res = await apiRequest(`/projects/${encodeURIComponent(pid)}/skills/converge-scripts`, {
    method: 'POST',
    body: {},
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已完成 _shared 公共脚本漂移收敛' : (res.error ?? '脚本收敛失败'),
    data: res.data,
  }
}

export async function listProjectAdapters(
  pid: string,
): Promise<BridgeResult<{ adapters: AdapterRecord[] }>> {
  const res = await apiRequest<{ adapters: AdapterRecord[] }>(
    `/projects/${encodeURIComponent(pid)}/adapters`,
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已加载平台适配器列表' : (res.error ?? '加载适配器失败'),
    data: res.data,
  }
}

export async function createProjectAdapter(
  pid: string,
  input: {
    adapterType: 'bomp65' | 'dify' | 'openapi_generic' | 'offline_bundle'
    baseUrl?: string
    adminJwt?: string
    openApiToken?: string
    protectedDomains: string[]
    mappingConfig?: Record<string, unknown>
    idempotencyKey?: string
  },
): Promise<BridgeResult<{ adapter?: AdapterRecord }>> {
  const { idempotencyKey, ...payload } = input
  const res = await apiRequest<{ adapter?: AdapterRecord }>(
    `/projects/${encodeURIComponent(pid)}/adapters`,
    {
      method: 'POST',
      body: payload,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '平台适配器已加密保存' : (res.error ?? '适配器保存失败'),
    data: res.data,
  }
}

export async function testAdapterConnection(
  pid: string,
  aid: string,
): Promise<BridgeResult<{ ok: boolean; latencyMs: number; message: string }>> {
  const res = await apiRequest<{ ok: boolean; latencyMs: number; message: string }>(
    `/projects/${encodeURIComponent(pid)}/adapters/${encodeURIComponent(aid)}/test`,
    { method: 'POST' },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.data?.message ?? res.error ?? '连接测试完成',
    data: res.data,
  }
}

export async function runAdapterPreflight(pid: string, aid: string): Promise<BridgeResult> {
  const res = await apiRequest(
    `/projects/${encodeURIComponent(pid)}/adapters/${encodeURIComponent(aid)}/preflight`,
    { method: 'POST' },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? 'L0 10 秒排雷已执行' : (res.error ?? 'L0 排雷失败'),
    data: res.data,
  }
}

export async function syncProjectAdapter(
  pid: string,
  aid: string,
  body: Record<string, unknown>,
): Promise<BridgeResult<{ ok?: boolean; code?: string; domainId?: string; version?: string; error?: string }>> {
  const res = await apiRequest<{ ok?: boolean; code?: string; domainId?: string; version?: string; error?: string }>(
    `/projects/${encodeURIComponent(pid)}/adapters/${encodeURIComponent(aid)}/sync`,
    { method: 'POST', body },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '平台同步执行完成' : (res.error ?? `HTTP ${res.status}`),
    data: res.data,
  }
}

export async function fetchWorkbenchSummary(
  pid: string,
): Promise<BridgeResult<WorkbenchSummaryPayload>> {
  const res = await apiRequest<WorkbenchSummaryPayload>(
    `/projects/${encodeURIComponent(pid)}/eval/workbench-summary`,
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已刷新 8798 评测台与门禁记录' : (res.error ?? '拉取评测摘要失败'),
    data: res.data,
  }
}

export async function fetchStagingDiffs(
  pid: string,
): Promise<BridgeResult<{ diffs: StagingDiffRecord[] }>> {
  const res = await apiRequest<{ diffs: StagingDiffRecord[] }>(
    `/projects/${encodeURIComponent(pid)}/staging-diffs`,
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已加载 Staging Diff 记录' : (res.error ?? '加载 Diff 失败'),
    data: res.data,
  }
}

export async function clusterProjectDiffs(
  pid: string,
): Promise<
  BridgeResult<{
    totalDiffs: number
    clusterCount: number
    clusters: Array<{
      clusterKey?: string
      cause?: string
      diffIds?: string[]
      key?: string
      count?: number
      sampleDiffIds?: string[]
    }>
  }>
> {
  const res = await apiRequest<{
    totalDiffs: number
    clusterCount: number
    clusters: Array<{
      clusterKey?: string
      cause?: string
      diffIds?: string[]
      key?: string
      count?: number
      sampleDiffIds?: string[]
    }>
  }>(`/projects/${encodeURIComponent(pid)}/staging-diffs/cluster`, { method: 'POST', body: {} })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? 'Staging Diff 根因聚类完成' : (res.error ?? '聚类失败'),
    data: res.data,
  }
}

export async function extractProjectDiffs(
  pid: string,
): Promise<BridgeResult<{ extractedCount: number; drafts: Array<{ ruleId: string; yamlSnippet: string }> }>> {
  const res = await apiRequest<{
    extractedCount: number
    drafts: Array<{ ruleId: string; yamlSnippet: string }>
  }>(`/projects/${encodeURIComponent(pid)}/staging-diffs/extract`, { method: 'POST', body: {} })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? `已从待回流 Diff 提炼 ${res.data?.extractedCount ?? 0} 条隐形规则`
      : (res.error ?? '提炼隐形规则失败'),
    data: res.data,
  }
}

export async function triggerWorkbenchBatch(
  pid: string,
  input: { evalProjectId: string; agentId: string; split: 'regression' | 'holdout'; concurrency?: number },
): Promise<BridgeResult> {
  const res = await apiRequest(`/projects/${encodeURIComponent(pid)}/eval/workbench/batches`, {
    method: 'POST',
    body: input,
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '8798 回归批次已下发' : (res.error ?? '8798 服务未连接或批次下发失败'),
    data: res.data,
  }
}

export async function runL5ShadowReplay(pid: string): Promise<
  BridgeResult<{
    projectId: string
    adapterUsed?: string
    liveCallsSucceeded?: number
    stats?: {
      total: number
      succeeded: number
      failed: number
      errorRate: number
      p50Ms: number
      p95Ms: number
      p99Ms: number
      estimatedCostCny?: number
    }
  }>
> {
  const res = await apiRequest<{
    projectId: string
    adapterUsed?: string
    liveCallsSucceeded?: number
    stats?: {
      total: number
      succeeded: number
      failed: number
      errorRate: number
      p50Ms: number
      p95Ms: number
      p99Ms: number
      estimatedCostCny?: number
    }
  }>(`/projects/${encodeURIComponent(pid)}/eval/l5-shadow-replay`, {
    method: 'POST',
    body: { concurrency: 2, pricePer1kInput: 0.002, pricePer1kOutput: 0.006, useLiveAdapter: true },
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? 'L5 影子流量压测已完成' : (res.error ?? 'L5 压测失败'),
    data: res.data,
  }
}

export type PrrExportFormat = 'md' | 'docx' | 'pdf'

export interface PrrExportResponse {
  relativePath?: string
  filename?: string
  format?: PrrExportFormat
  mimeType?: string
  digest?: string
  contentBase64?: string
}

export async function exportPrrReport(
  pid: string,
  format: PrrExportFormat = 'md',
): Promise<BridgeResult<PrrExportResponse>> {
  const res = await apiRequest<PrrExportResponse>(
    `/projects/${encodeURIComponent(pid)}/eval/export-prr`,
    { method: 'POST', body: { format } },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? `PRR 报告 (${format.toUpperCase()}) 已导出（SHA-256: ${res.data?.digest?.slice(0, 10) ?? '-'}...）`
      : (res.error ?? 'PRR 报告导出失败'),
    data: res.data,
  }
}

export interface BranchGateCheckPayload {
  projectId: string
  branch: string
  allPassed: boolean
  gates: Record<'L0' | 'L1' | 'L2' | 'L3' | 'L4_SYNC', 'pass' | 'fail' | 'missing'>
  missingOrFailed: string[]
}

export async function inspectProjectBranchGates(
  pid: string,
  branch: string,
): Promise<BridgeResult<BranchGateCheckPayload>> {
  const res = await apiRequest<BranchGateCheckPayload>(
    `/projects/${encodeURIComponent(pid)}/branches/${encodeURIComponent(branch)}/gate-check`,
    { method: 'POST', body: {} },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已完成分支 L0–L4 门禁校验' : (res.error ?? '门禁校验失败'),
    data: res.data,
  }
}

export async function gatedMergeProjectBranch(
  pid: string,
  sourceBranch: string,
  targetBranch = 'main',
): Promise<
  BridgeResult<{
    merged: boolean
    targetBranch: string
    previousSnapshotSha: string
    commitSha: string
  }>
> {
  const res = await apiRequest<{
    merged: boolean
    targetBranch: string
    previousSnapshotSha: string
    commitSha: string
  }>(`/projects/${encodeURIComponent(pid)}/branches/${encodeURIComponent(sourceBranch)}/gated-merge`, {
    method: 'POST',
    body: { targetBranch },
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? `门禁全绿，已安全合并至 ${targetBranch} (${res.data?.commitSha ?? ''})`
      : (res.error ?? '门禁拦截：合并未通过'),
    data: res.data,
  }
}

export interface GitSnapshotItem {
  sha: string
  shortSha: string
  message: string
  date: string
}

export async function listProjectSnapshots(
  pid: string,
): Promise<BridgeResult<{ activeBranch: string; snapshots: GitSnapshotItem[] }>> {
  const res = await apiRequest<{ activeBranch: string; snapshots: GitSnapshotItem[] }>(
    `/projects/${encodeURIComponent(pid)}/branches/snapshots`,
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已加载历史版本快照' : (res.error ?? '获取快照失败'),
    data: res.data,
  }
}

export async function rollbackProjectSnapshot(
  pid: string,
  snapshotSha: string,
  targetBranch = 'main',
): Promise<BridgeResult<{ rolledBack: boolean; commitSha: string; restoredFrom: string }>> {
  const res = await apiRequest<{ rolledBack: boolean; commitSha: string; restoredFrom: string }>(
    `/projects/${encodeURIComponent(pid)}/branches/rollback`,
    { method: 'POST', body: { snapshotSha, targetBranch } },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? `已安全回滚至快照 ${snapshotSha.slice(0, 7)}（新提交 ${res.data?.commitSha ?? ''}）`
      : (res.error ?? '快照回滚失败'),
    data: res.data,
  }
}

export interface BankWideTableItem {
  tableName: string
  layer: 'ECIF' | 'DWS' | 'DM'
  primaryKey: string[]
  partitionKey: string
  freshnessSla: string
  piiColumns: string[]
  columns: string[]
}

export interface BankSkillTemplateItem {
  slug: string
  label: string
  category: string
  sharedScripts: string[]
  summary: string
}

export interface BankDomainTemplateItem {
  id: 'retail_crm' | 'credit_corp' | 'npl_recovery' | 'ecif_dws'
  name: string
  complianceDomain: string
  protectedCoreDomains: string[]
  wideTables: BankWideTableItem[]
  objectTypes: Array<{ type: string; materialized: string[] }>
  starterSkills: BankSkillTemplateItem[]
  mainAgentRoute: string
}

export async function fetchBankTemplates(): Promise<
  BridgeResult<{ templates: BankDomainTemplateItem[]; totalSkills: number }>
> {
  const res = await apiRequest<{ templates: BankDomainTemplateItem[]; totalSkills: number }>('/templates')
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已加载银行领域资产模板库' : (res.error ?? '加载模板库失败'),
    data: res.data,
  }
}

export async function applyProjectBankTemplate(
  pid: string,
  templateId: string,
  selectedSkillSlugs?: string[],
): Promise<BridgeResult<{ generatedFiles: string[]; selectedSkills: BankSkillTemplateItem[] }>> {
  const res = await apiRequest<{
    generatedFiles: string[]
    selectedSkills: BankSkillTemplateItem[]
  }>(`/projects/${encodeURIComponent(pid)}/apply-template`, {
    method: 'POST',
    body: {
      templateId,
      ...(selectedSkillSlugs && selectedSkillSlugs.length > 0 ? { selectedSkillSlugs } : {}),
    },
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? `已按需剪裁导入 ${res.data?.selectedSkills?.length ?? 0} 个技能模板（生成 ${res.data?.generatedFiles?.length ?? 0} 个工程文件）`
      : (res.error ?? '模板导入失败'),
    data: res.data,
  }
}

export interface AssetVersionItem {
  id: string
  kind: 'shared_script' | 'common_skill'
  name: string
  fileName: string
  version: string
  summary: string
  sha256: string
  updatedAt: string
  changelog: string[]
  adoptions: Array<{
    projectId: string
    projectSlug: string
    projectName: string
    status: 'synced' | 'outdated' | 'not_installed'
    localSha256: string | null
  }>
  syncedCount: number
  outdatedCount: number
}

export interface AssetCenterSummary {
  totalProjects: number
  totalCanonicalAssets: number
  totalTemplateSkills: number
  totalWorkspaceSkills: number
  reusedWorkspaceSkills: number
  reuseRatePct: number
  meetsReuseTarget: boolean
  assets: AssetVersionItem[]
}

export async function fetchAssetCenter(): Promise<BridgeResult<AssetCenterSummary>> {
  const res = await apiRequest<AssetCenterSummary>('/asset-center')
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已加载跨项目资产版本中心' : (res.error ?? '加载资产版本中心失败'),
    data: res.data,
  }
}

export async function publishAssetVersion(input: {
  assetId: string
  changelogNote?: string
}): Promise<BridgeResult<{ asset: AssetVersionItem; summary: AssetCenterSummary }>> {
  const res = await apiRequest<{ asset: AssetVersionItem; summary: AssetCenterSummary }>(
    '/asset-center/publish',
    { method: 'POST', body: input },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? `已发布 ${res.data?.asset?.name ?? ''} 新版本 ${res.data?.asset?.version ?? ''}`
      : (res.error ?? '发布版本失败'),
    data: res.data,
  }
}

export async function syncAssetCenter(input?: {
  assetId?: string
  projectIds?: string[]
}): Promise<BridgeResult<{ syncedFiles: Array<{ projectSlug: string; path: string }>; summary: AssetCenterSummary }>> {
  const res = await apiRequest<{
    syncedFiles: Array<{ projectSlug: string; path: string }>
    summary: AssetCenterSummary
  }>('/asset-center/sync', { method: 'POST', body: input ?? {} })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? `已跨项目同步 ${res.data?.syncedFiles?.length ?? 0} 份公共脚本`
      : (res.error ?? '跨项目同步失败'),
    data: res.data,
  }
}

export async function updateStudioProject(
  pid: string,
  patch: {
    name?: string
    activeBranch?: string
    workbenchEvalProjectId?: string | null
    status?: 'draft' | 'building' | 'staging' | 'released' | 'archived'
    riskLevel?: 'low' | 'medium' | 'high' | 'critical'
    remarks?: string | null
  },
): Promise<BridgeResult<{ project?: ProjectRecord }>> {
  const res = await apiRequest<{ project?: ProjectRecord }>(
    `/projects/${encodeURIComponent(pid)}`,
    { method: 'PUT', body: patch },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '项目配置已保存' : (res.error ?? '项目更新失败'),
    data: res.data,
  }
}

export async function deleteStudioProject(pid: string): Promise<BridgeResult<{ ok: boolean }>> {
  const res = await apiRequest<{ ok: boolean }>(`/projects/${encodeURIComponent(pid)}`, {
    method: 'DELETE',
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '项目已删除' : (res.error ?? '项目删除失败'),
    data: res.data,
  }
}

export async function updateStudioLlmProfile(
  id: string,
  patch: {
    name?: string
    role?: 'reasoning' | 'fast_tool' | 'embedding'
    provider?: 'openai_compat' | 'vllm' | 'ollama' | 'deepseek' | 'qwen'
    baseUrl?: string
    modelName?: string
    apiKey?: string
  },
): Promise<BridgeResult<{ profile?: LlmProfileRecord }>> {
  const res = await apiRequest<{ profile?: LlmProfileRecord }>(
    `/llm-profiles/${encodeURIComponent(id)}`,
    { method: 'PUT', body: patch },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '算力配置已更新' : (res.error ?? '算力配置更新失败'),
    data: res.data,
  }
}

export async function deleteStudioLlmProfile(id: string): Promise<BridgeResult<{ ok: boolean }>> {
  const res = await apiRequest<{ ok: boolean }>(`/llm-profiles/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '算力配置已移除' : (res.error ?? '算力删除失败'),
    data: res.data,
  }
}

export async function updateProjectAdapter(
  pid: string,
  aid: string,
  patch: {
    adapterType?: 'bomp65' | 'dify' | 'openapi_generic' | 'offline_bundle'
    baseUrl?: string | null
    adminJwt?: string
    openApiToken?: string
    protectedDomains?: string[]
    mappingConfig?: Record<string, unknown> | null
  },
): Promise<BridgeResult<{ adapter?: AdapterRecord }>> {
  const res = await apiRequest<{ adapter?: AdapterRecord }>(
    `/projects/${encodeURIComponent(pid)}/adapters/${encodeURIComponent(aid)}`,
    { method: 'PUT', body: patch },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '平台适配器配置已更新' : (res.error ?? '更新适配器失败'),
    data: res.data,
  }
}

export async function deleteProjectAdapter(
  pid: string,
  aid: string,
): Promise<BridgeResult<{ ok: boolean }>> {
  const res = await apiRequest<{ ok: boolean }>(
    `/projects/${encodeURIComponent(pid)}/adapters/${encodeURIComponent(aid)}`,
    { method: 'DELETE' },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '平台适配器已删除' : (res.error ?? '删除适配器失败'),
    data: res.data,
  }
}

export async function fetchActivityFeed(): Promise<
  BridgeResult<{
    items: Array<{
      id: string
      kind: 'gate'
      projectId: string
      projectName: string
      projectSlug: string
      branch: string
      level: string
      passed: boolean
      createdAt: string
    }>
  }>
> {
  const res = await apiRequest<{
    items: Array<{
      id: string
      kind: 'gate'
      projectId: string
      projectName: string
      projectSlug: string
      branch: string
      level: string
      passed: boolean
      createdAt: string
    }>
  }>('/activity')
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已加载门禁与发布日志' : (res.error ?? '加载日志失败'),
    data: res.data,
  }
}

export async function loadWorkspaceArtifact<T = unknown>(
  pid: string,
  name: string,
): Promise<BridgeResult<{ exists: boolean; data: T | null; path: string }>> {
  const res = await apiRequest<{ exists: boolean; data: T | null; path: string }>(
    `/projects/${encodeURIComponent(pid)}/artifacts/${encodeURIComponent(name)}`,
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已读取工作区资产' : (res.error ?? '读取资产失败'),
    data: res.data,
  }
}

export async function saveWorkspaceArtifact<T = unknown>(
  pid: string,
  name: string,
  data: T,
): Promise<BridgeResult<{ ok: boolean; path: string; savedAt: string }>> {
  const res = await apiRequest<{ ok: boolean; path: string; savedAt: string }>(
    `/projects/${encodeURIComponent(pid)}/artifacts/${encodeURIComponent(name)}`,
    { method: 'PUT', body: { data } },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已持久化至项目工作区' : (res.error ?? '保存失败'),
    data: res.data,
  }
}

export interface HostCapabilitiesPayload {
  bridgeVersion: string
  deploymentMode: 'dsh_plugin' | 'standalone_escape_hatch'
  dshVersion: string | null
  dataDir: string
  dshHome: string
  dataDirIsolatedFromDshHome: boolean
  overlayPatchPath: string
  coreContracts: { webServer: boolean; dataVolume: boolean }
  capabilities: {
    autonomousSession: { available: boolean; mode: string; reason?: string }
    mcpRegistry: { available: boolean; mode: string; serverCount: number; reason?: string }
    otlpTraces: { available: boolean; protocol: string; endpoint: string; ingestedCount: number }
    feedbackStream: { available: boolean; mode: string; reason?: string }
  }
  degradedReasons: string[]
  upgradeReadiness: {
    status: 'ready' | 'degraded'
    checks: Array<{ name: string; ok: boolean; detail: string }>
  }
  probedAt: string
}

export interface LaunchFixSessionPayload {
  ok: boolean
  mode: 'dsh_bridge' | 'degraded_prompt_copy'
  sessionId?: string
  workspacePath: string
  branch: string
  recommendedModel: string | null
  fixPrompt: string
  degradedReason?: string
}

export async function fetchHostCapabilities(): Promise<BridgeResult<HostCapabilitiesPayload>> {
  const res = await apiRequest<HostCapabilitiesPayload>('/host-capabilities')
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已完成 DSH 底座兼容探测' : (res.error ?? '底座能力探测失败'),
    data: res.data,
  }
}

export async function launchDshFixSession(
  pid: string,
  issueSummary: string,
  gateLevel = 'L1',
): Promise<BridgeResult<LaunchFixSessionPayload>> {
  const res = await apiRequest<LaunchFixSessionPayload>(
    `/projects/${encodeURIComponent(pid)}/dsh/launch-fix-session`,
    { method: 'POST', body: { issueSummary, gateLevel } },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? res.data?.mode === 'dsh_bridge'
        ? `已唤起智能修复会话 (${res.data.sessionId})`
        : '已生成带项目上下文的智能修复指引，可直接复制执行'
      : (res.error ?? '唤起修复助手失败'),
    data: res.data,
  }
}

export interface McpServerItem {
  id: string
  name: string
  transport: 'stdio' | 'sse' | 'http' | 'unknown'
  endpointOrCommand: string
  source: 'protocol_config' | 'dsh_bridge'
  status: 'ready' | 'degraded'
  readonly?: boolean
}

export interface McpDiscoveryPayload {
  source: 'protocol_config' | 'dsh_bridge' | 'none'
  servers: McpServerItem[]
  degradedReason?: string
}

export async function fetchMcpServers(): Promise<BridgeResult<McpDiscoveryPayload>> {
  const res = await apiRequest<McpDiscoveryPayload>('/dsh/mcp-servers')
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已加载托管外部工具清单' : (res.error ?? '读取外部工具清单失败'),
    data: res.data,
  }
}

export interface RuntimeTraceSpanItem {
  traceId: string
  spanId: string
  parentSpanId?: string
  projectId: string
  name: string
  serviceName: string
  status: 'ok' | 'error'
  startTimeMs: number
  durationMs: number
  attributes: Record<string, string | number | boolean>
}

export async function fetchProjectTraces(
  pid: string,
  limit = 60,
): Promise<BridgeResult<{ projectId: string; total: number; spans: RuntimeTraceSpanItem[] }>> {
  const res = await apiRequest<{ projectId: string; total: number; spans: RuntimeTraceSpanItem[] }>(
    `/projects/${encodeURIComponent(pid)}/traces?limit=${encodeURIComponent(String(limit))}`,
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已加载调用链运行轨迹' : (res.error ?? '读取运行轨迹失败'),
    data: res.data,
  }
}

export async function ingestSampleOtlpTrace(
  pid: string,
  traceId: string,
): Promise<BridgeResult<{ ok: boolean; acceptedSpans: number }>> {
  const nowNs = BigInt(Date.now()) * 1_000_000n
  const makeSpan = (
    spanId: string,
    parentSpanId: string | undefined,
    name: string,
    offsetMs: number,
    durationMs: number,
    attrs: Array<{ key: string; value: { stringValue?: string; intValue?: number } }>,
  ) => ({
    traceId,
    spanId,
    ...(parentSpanId ? { parentSpanId } : {}),
    name,
    startTimeUnixNano: String(nowNs + BigInt(offsetMs) * 1_000_000n),
    endTimeUnixNano: String(nowNs + BigInt(offsetMs + durationMs) * 1_000_000n),
    status: { code: 1 },
    attributes: attrs,
  })

  const rootId = `${traceId.slice(-6)}01`
  const payload = {
    resourceSpans: [
      {
        resource: {
          attributes: [{ key: 'service.name', value: { stringValue: 'fde-live-probe' } }],
        },
        scopeSpans: [
          {
            spans: [
              makeSpan(rootId, undefined, 'agent.request.handle', 0, 295, [
                { key: 'fde.project_id', value: { stringValue: pid } },
                { key: 'fde.channel', value: { stringValue: 'workbench_live_probe' } },
              ]),
              makeSpan(`${traceId.slice(-6)}02`, rootId, 'guardrails.input.check', 5, 4, [
                { key: 'fde.project_id', value: { stringValue: pid } },
                { key: 'guardrail.verdict', value: { stringValue: 'allow' } },
              ]),
              makeSpan(`${traceId.slice(-6)}03`, rootId, 'mcp.ecif_readonly.query', 16, 138, [
                { key: 'fde.project_id', value: { stringValue: pid } },
                { key: 'mcp.server', value: { stringValue: 'ecif-customer-readonly' } },
              ]),
              makeSpan(`${traceId.slice(-6)}04`, rootId, 'ontology.three_value.eval', 160, 82, [
                { key: 'fde.project_id', value: { stringValue: pid } },
                { key: 'ontology.outcome', value: { stringValue: 'UNKNOWN_SAFE_DEGRADE' } },
              ]),
              makeSpan(`${traceId.slice(-6)}05`, rootId, 'guardrails.output.sanitize', 248, 7, [
                { key: 'fde.project_id', value: { stringValue: pid } },
                { key: 'guardrail.pii_masked', value: { intValue: 1 } },
              ]),
            ],
          },
        ],
      },
    ],
  }

  const res = await apiRequest<{ ok: boolean; acceptedSpans: number }>(
    `/otel/v1/traces?projectId=${encodeURIComponent(pid)}`,
    { method: 'POST', body: payload },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已采集一条模拟调用链并写入本地轨迹库' : (res.error ?? '采集轨迹失败'),
    data: res.data,
  }
}

export type GuardrailStage = 'input' | 'tool' | 'output'
export type GuardrailAction = 'allow' | 'blocked' | 'redacted'

export interface GuardrailHitItem {
  stage: GuardrailStage
  ruleCode: string
  action: 'blocked' | 'redacted'
  severity: 'high' | 'medium'
  summaryZh: string
  summaryEn?: string
}

export interface GuardrailCheckPayload {
  userInput?: string
  toolCall?: {
    toolName: string
    operation?: 'read' | 'write'
    targetDomain?: string
    requestedFields?: string[]
    currentToolCount?: number
  }
  modelOutput?: string
  config?: {
    maxToolCalls?: number
    protectedDomains?: string[]
    allowedFields?: string[]
  }
  traceId?: string
  persistAudit?: boolean
}

export interface GuardrailCheckResponse {
  projectId: string
  allowed: boolean
  action: GuardrailAction
  sanitizedOutput?: string
  hits: GuardrailHitItem[]
  durationMs: number
  eventIds: string[]
}

export interface GuardrailAuditEvent {
  id: string
  project_id: string
  trace_id: string | null
  stage: GuardrailStage
  rule_code: string
  action: GuardrailAction
  redacted_summary: string
  duration_ms: number
  created_at: string
}

export async function runRuntimeGuardrailsCheck(
  pid: string,
  payload: GuardrailCheckPayload,
): Promise<BridgeResult<GuardrailCheckResponse>> {
  const res = await apiRequest<GuardrailCheckResponse>(
    `/projects/${encodeURIComponent(pid)}/guardrails/check`,
    { method: 'POST', body: payload },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? res.data?.allowed
        ? `安全护栏核验完成（${res.data.durationMs.toFixed(1)}ms）`
        : `安全护栏已拦截高风险请求（${res.data?.durationMs.toFixed(1)}ms）`
      : (res.error ?? '护栏检测失败'),
    data: res.data,
  }
}

export async function fetchGuardrailEvents(
  pid: string,
  limit = 40,
): Promise<BridgeResult<{ projectId: string; total: number; events: GuardrailAuditEvent[] }>> {
  const res = await apiRequest<{ projectId: string; total: number; events: GuardrailAuditEvent[] }>(
    `/projects/${encodeURIComponent(pid)}/guardrails/events?limit=${encodeURIComponent(String(limit))}`,
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已加载安全护栏拦截审计记录' : (res.error ?? '读取护栏审计失败'),
    data: res.data,
  }
}

export interface PassKCaseResultItem {
  caseId: string
  titleZh: string
  category: 'compliance' | 'fallback' | 'data_query' | 'redline'
  highRisk: boolean
  k: number
  passedTrials: number
  passAtK: boolean
  passPowK: boolean
  avgLatencyMs: number
  failureReasons: string[]
}

export interface PassKRunView {
  id: string
  projectId: string
  branchName: string
  batchId: string
  k: number
  totalCases: number
  passAtKCount: number
  passPowKCount: number
  passAtKPct: number
  passPowKPct: number
  thresholdPct: number
  meetsThreshold: boolean
  unstableCases: PassKCaseResultItem[]
  cases: PassKCaseResultItem[]
  durationMs: number
  createdAt: string
}

export async function fetchPassKRuns(
  pid: string,
  limit = 12,
): Promise<BridgeResult<{ projectId: string; total: number; runs: PassKRunView[] }>> {
  const res = await apiRequest<{ projectId: string; total: number; runs: PassKRunView[] }>(
    `/projects/${encodeURIComponent(pid)}/eval/pass-k?limit=${encodeURIComponent(String(limit))}`,
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已加载连续稳定性复测记录' : (res.error ?? '读取稳定性复测记录失败'),
    data: res.data,
  }
}

export async function triggerPassKRun(
  pid: string,
  input?: { k?: number; thresholdPct?: number },
): Promise<
  BridgeResult<{
    report: {
      batchId: string
      k: number
      thresholdPct: number
      totalCases: number
      passAtKCount: number
      passPowKCount: number
      passAtKPct: number
      passPowKPct: number
      meetsThreshold: boolean
      cases: PassKCaseResultItem[]
      unstableCases: PassKCaseResultItem[]
      durationMs: number
      evaluatedAt: string
    }
  }>
> {
  const res = await apiRequest<{
    report: {
      batchId: string
      k: number
      thresholdPct: number
      totalCases: number
      passAtKCount: number
      passPowKCount: number
      passAtKPct: number
      passPowKPct: number
      meetsThreshold: boolean
      cases: PassKCaseResultItem[]
      unstableCases: PassKCaseResultItem[]
      durationMs: number
      evaluatedAt: string
    }
  }>(`/projects/${encodeURIComponent(pid)}/eval/pass-k`, {
    method: 'POST',
    body: { k: input?.k ?? 3, thresholdPct: input?.thresholdPct ?? 95 },
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? `连续 ${res.data?.report.k ?? 3} 次稳定性复测完成：稳定通过率 ${res.data?.report.passPowKPct ?? 0}%`
      : (res.error ?? '连续稳定性复测失败'),
    data: res.data,
  }
}

export interface CandidateBacktestMetricsView {
  regressionPassPct: number
  fallbackHitPct: number
  passPow3Pct: number
  redlineBlockPct: number
}

export interface CandidateBacktestRecordView {
  id: string
  projectId: string
  clusterId: string
  clusterTitleZh: string
  candidateBranch: string
  baseBranch: string
  commitSha: string
  tacitYaml: string
  status: 'tested' | 'promoted' | 'rejected'
  evaluation: {
    clusterId: string
    clusterTitleZh: string
    before: CandidateBacktestMetricsView
    after: CandidateBacktestMetricsView
    improved: boolean
    zeroRegression: boolean
    readyForSignOff: boolean
    caseDeltas: Array<{
      caseId: string
      titleZh: string
      beforeStatus: 'PASS' | 'DIFF'
      afterStatus: 'PASS' | 'DIFF'
      noteZh: string
    }>
  }
  createdAt: string
  promotedAt?: string
  mergeCommitSha?: string
}

export async function fetchCandidateBacktests(
  pid: string,
): Promise<BridgeResult<{ projectId: string; total: number; backtests: CandidateBacktestRecordView[] }>> {
  const res = await apiRequest<{
    projectId: string
    total: number
    backtests: CandidateBacktestRecordView[]
  }>(`/projects/${encodeURIComponent(pid)}/staging-diffs/candidate-backtests`)
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok ? '已加载候选规则分支回测记录' : (res.error ?? '读取分支回测记录失败'),
    data: res.data,
  }
}

export async function runCandidateRuleBacktest(
  pid: string,
  input: { clusterId: string; clusterTitleZh: string; tacitYaml: string },
): Promise<
  BridgeResult<{ ok: boolean; record: CandidateBacktestRecordView; restoredBranch: string }>
> {
  const res = await apiRequest<{
    ok: boolean
    record: CandidateBacktestRecordView
    restoredBranch: string
  }>(`/projects/${encodeURIComponent(pid)}/staging-diffs/candidate-backtest`, {
    method: 'POST',
    body: input,
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? res.data?.record.evaluation.readyForSignOff
        ? `已在隔离分支 ${res.data.record.candidateBranch} 完成回测：指标提升且零回退，可审签合入`
        : '分支回测未通过零回退门禁，已自动拦截晋级'
      : (res.error ?? '候选规则分支回测失败'),
    data: res.data,
  }
}

export async function promoteCandidateRuleBacktest(
  pid: string,
  input: { backtestId: string; targetBranch?: string },
): Promise<BridgeResult<{ ok: boolean; record: CandidateBacktestRecordView }>> {
  const res = await apiRequest<{ ok: boolean; record: CandidateBacktestRecordView }>(
    `/projects/${encodeURIComponent(pid)}/staging-diffs/candidate-promote`,
    { method: 'POST', body: input },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? `候选规则已审签并合入主干 (${res.data?.record.baseBranch ?? 'main'})`
      : (res.error ?? '候选规则合入被门禁拦截'),
    data: res.data,
  }
}

export interface IncrementalOfflinePackResult {
  ok: boolean
  manifest: {
    format: string
    generatedAt: string
    baseVersion: string
    siteLabel: string
    projectSlug: string | null
    projectBranch: string | null
    fileCount: number
    totalBytes: number
    bundleDigest: string
    zeroCdnAudit: {
      scannedFiles: number
      violations: Array<{ file: string; match: string | null }>
      passed: boolean
    }
    healthCheckScript: string
    deltaFiles: Array<{ path: string; bytes: number; sha256: string }>
  }
  inspectScript: string
  summary: {
    fileCount: number
    totalBytes: number
    zeroCdnPassed: boolean
    bundleDigest: string
    siteLabel: string
    generatedAt: string
  }
}

export async function exportIncrementalOfflinePack(input: {
  projectId?: string
  siteLabel?: string
  baseVersion?: string
}): Promise<BridgeResult<IncrementalOfflinePackResult>> {
  const res = await apiRequest<IncrementalOfflinePackResult>('/offline/incremental-pack', {
    method: 'POST',
    body: input,
  })
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? `已生成多现场轻量增量包（${res.data?.summary.fileCount ?? 0} 个增量文件，含 10 秒巡检脚本）`
      : (res.error ?? '生成轻量增量包失败'),
    data: res.data,
  }
}

export interface PromoteTraceCaseResult {
  ok: boolean
  caseItem: {
    id: string
    title: string
    question: string
    expectedBehavior: string
    category: string
    sourceTraceId: string
    sourceSpanName: string
    hasError: boolean
    durationMs: number
    createdAt: string
  }
  datasetPath: string
  totalCases: number
  linkedDiffId: string | null
}

export async function promoteTraceToRegressionCase(
  pid: string,
  input: {
    traceId: string
    spanId?: string
    title?: string
    question?: string
    expectedBehavior?: string
    recordStagingDiff?: boolean
  },
): Promise<BridgeResult<PromoteTraceCaseResult>> {
  const res = await apiRequest<PromoteTraceCaseResult>(
    `/projects/${encodeURIComponent(pid)}/traces/promote-case`,
    { method: 'POST', body: input },
  )
  return {
    ok: res.ok,
    status: res.status,
    message: res.ok
      ? `已转为回归用例并写入评测题库（当前共 ${res.data?.totalCases ?? 1} 条）`
      : (res.error ?? '转为回归用例失败'),
    data: res.data,
  }
}
