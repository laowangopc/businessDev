export async function fdeFetch<T = unknown>(
  path: string,
  options?: { method?: string; body?: unknown },
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  try {
    const res = await fetch(`/api/fde${path}`, {
      method: options?.method ?? 'GET',
      ...(options?.body !== undefined
        ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(options.body) }
        : {}),
    })
    const text = await res.text()
    let data: T | null = null
    try {
      data = JSON.parse(text) as T
    } catch {
      data = null
    }
    return {
      ok: res.ok,
      status: res.status,
      data,
      ...(res.ok ? {} : { error: (data as { error?: string } | null)?.error ?? (text || `HTTP ${res.status}`) }),
    }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

export interface ProjectItem {
  id: string
  slug: string
  name: string
  workspace_path: string
  active_branch: string
  workbench_eval_project_id: string | null
  updated_at: string
}

export interface LlmProfileItem {
  id: string
  name: string
  role: 'reasoning' | 'fast_tool' | 'embedding'
  provider: string
  base_url: string
  model_name: string
  masked_api_key: string
  capabilities: {
    reachable: boolean
    ttftMs?: number
    supportsTools: boolean
    reasoningFormat: string
    jsonMode: boolean
    maxContext?: number
    error?: string
  } | null
}
