export interface EvalWorkbenchClientOptions {
  baseUrl?: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export class EvalWorkbenchClient {
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly timeoutMs: number

  constructor(options?: EvalWorkbenchClientOptions) {
    this.baseUrl = (options?.baseUrl ?? process.env.FDE_EVAL_WORKBENCH_URL ?? 'http://127.0.0.1:8798').replace(
      /\/+$/,
      '',
    )
    this.fetchImpl = options?.fetchImpl ?? fetch
    this.timeoutMs = options?.timeoutMs ?? 15_000
  }

  private async request<T = unknown>(method: string, path: string, body?: unknown): Promise<{
    ok: boolean
    status: number
    data: T | null
    error?: string
  }> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        ...(body !== undefined ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
        signal: controller.signal,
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
        ...(res.ok ? {} : { error: text.slice(0, 300) || `HTTP ${res.status}` }),
      }
    } catch (err) {
      return {
        ok: false,
        status: 0,
        data: null,
        error: err instanceof Error ? err.message : String(err),
      }
    } finally {
      clearTimeout(timer)
    }
  }

  health() {
    return this.request<{ status?: string }>('GET', '/api/health')
  }

  listProjects() {
    return this.request<unknown>('GET', '/api/projects')
  }

  createProject(input: { name: string; code?: string; description?: string }) {
    return this.request<{ id?: string; projectId?: string }>('POST', '/api/projects', input)
  }

  configureConnection(projectId: string, input: { baseUrl: string; openApiToken: string; platformType?: string }) {
    return this.request('PUT', `/api/projects/${encodeURIComponent(projectId)}/connection`, input)
  }

  createAgent(projectId: string, input: { agentKey: string; name: string; description?: string }) {
    return this.request<{ id?: string; agentId?: string }>(
      'POST',
      `/api/projects/${encodeURIComponent(projectId)}/agents`,
      input,
    )
  }

  runTemplateProbe(projectId: string, agentId: string, input: { question: string }) {
    return this.request(
      'POST',
      `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/template-probes`,
      input,
    )
  }

  importBaselines(projectId: string, agentId: string, bundle: unknown) {
    return this.request(
      'POST',
      `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/cases/import`,
      bundle,
    )
  }

  startBatch(
    projectId: string,
    agentId: string,
    input: { split?: 'regression' | 'holdout'; skillId?: string; concurrency?: number },
  ) {
    // Intranet GPU safety cap: default concurrency 2, max 10
    const concurrency = Math.max(1, Math.min(10, input.concurrency ?? 2))
    return this.request(
      'POST',
      `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/batches`,
      { ...input, concurrency },
    )
  }

  compareBatches(projectId: string, agentId: string, baseBatchId: string, targetBatchId: string) {
    const qs = new URLSearchParams({ baseBatchId, targetBatchId }).toString()
    return this.request(
      'GET',
      `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/compare?${qs}`,
    )
  }

  submitReview(runId: string, input: { verdict: 'pass' | 'fail' | 'needs_fix'; note: string; reviewer?: string }) {
    return this.request('POST', `/api/runs/${encodeURIComponent(runId)}/reviews`, input)
  }
}
