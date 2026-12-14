import { apiRequest, type LlmProfileRecord, type ProjectRecord } from './fde.ts'

export interface BridgeResult<T = unknown> {
  ok: boolean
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

export async function createStudioProject(slug: string, name: string): Promise<BridgeResult> {
  const res = await apiRequest('/projects', { method: 'POST', body: { slug, name } })
  return {
    ok: res.ok,
    message: res.ok ? `项目 ${name} 已初始化` : (res.error ?? '项目初始化失败'),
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
    message: res.ok ? '3 秒内网协议探针已完成' : (res.error ?? '探针执行失败'),
    data: res.data,
  }
}

export async function runOntologyGenRecipes(pid: string, domainId: string): Promise<BridgeResult> {
  const res = await apiRequest(`/projects/${encodeURIComponent(pid)}/ontology/gen-recipes`, {
    method: 'POST',
    body: { domainId },
  })
  return {
    ok: res.ok,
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
    message: res.ok ? '已完成 _shared 公共脚本漂移收敛' : (res.error ?? '脚本收敛失败'),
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
    message: res.ok ? 'L0 10 秒排雷已执行' : (res.error ?? 'L0 排雷失败'),
    data: res.data,
  }
}

export async function runL5ShadowReplay(pid: string): Promise<BridgeResult> {
  const res = await apiRequest(`/projects/${encodeURIComponent(pid)}/eval/l5-shadow-replay`, {
    method: 'POST',
    body: { concurrency: 2, pricePer1kInput: 0.002, pricePer1kOutput: 0.006 },
  })
  return {
    ok: res.ok,
    message: res.ok ? 'L5 影子流量压测已完成' : (res.error ?? 'L5 压测失败'),
    data: res.data,
  }
}

export async function exportPrrReport(pid: string): Promise<BridgeResult<{ relativePath?: string; digest?: string }>> {
  const res = await apiRequest<{ relativePath?: string; digest?: string }>(
    `/projects/${encodeURIComponent(pid)}/eval/export-prr`,
    { method: 'POST', body: {} },
  )
  return {
    ok: res.ok,
    message: res.ok
      ? `PRR 报告已导出（SHA-256: ${res.data?.digest?.slice(0, 10) ?? '-'}...）`
      : (res.error ?? 'PRR 报告导出失败'),
    data: res.data,
  }
}
