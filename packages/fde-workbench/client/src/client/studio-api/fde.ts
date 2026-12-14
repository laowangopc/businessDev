export interface ProjectRecord {
  id: string
  slug: string
  name: string
  domainLabel?: string
  active_branch: string
  gates?: Record<'L0' | 'L1' | 'L2' | 'L3' | 'L4_SYNC', 'pass' | 'fail' | 'missing'>
  updated_at: string
}

export interface LlmProfileRecord {
  id: string
  name: string
  role: 'reasoning' | 'fast_tool'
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
  } | null
}

export interface AdapterRecord {
  id: string
  project_id: string
  adapter_type: 'bomp65' | 'openapi_generic' | 'offline_bundle'
  base_url: string | null
  protected_domains: string[]
  masked_credential: string
}

export async function apiRequest<T = unknown>(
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
      ...(res.ok ? {} : { error: (data as { error?: string } | null)?.error ?? `HTTP ${res.status}` }),
    }
  } catch (err) {
    return { ok: false, status: 0, data: null, error: err instanceof Error ? err.message : String(err) }
  }
}
