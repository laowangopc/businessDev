import { assertSafeIntranetUrl } from '@deepseek-ai/dsh-fde-workbench-core'
import { filterUtf8TextFiles } from './bomp65-adapter.ts'
import { BasePlatformAdapter, type AdapterCapabilities } from './interface.ts'
import { OfflineBundleAdapter } from './offline-adapter.ts'
import type { OpenApiMappingConfig } from './openapi-adapter.ts'

export const DIFY_DEFAULT_MAPPING: OpenApiMappingConfig = {
  schemaHealth: {
    method: 'GET',
    path: '/v1/datasets',
  },
  syncOntology: {
    method: 'POST',
    path: '/v1/datasets/import',
    requestMap: { domainId: 'dataset_id', note: 'memo' },
    responseMap: { version: 'batch' },
  },
  chatInvoke: {
    method: 'POST',
    path: '/v1/chat-messages',
    requestMap: {
      agentKey: 'inputs.agent',
      question: 'query',
      conversationId: 'conversation_id',
    },
    responseMap: {
      answer: 'answer',
      runId: 'message_id',
    },
  },
  runMonitor: {
    method: 'GET',
    path: '/v1/messages',
  },
}

export interface DifyAdapterConfig {
  baseUrl: string
  /** Dify App / Dataset Bearer API key (or openApiToken / adminJwt) */
  apiKey?: string
  /** Optional custom endpoint mapping overrides on top of Dify v1 presets */
  mapping?: OpenApiMappingConfig
  protectedDomains?: string[]
  workspacePath?: string
  fetchImpl?: typeof fetch
}

/**
 * First-class Dify Enterprise intranet adapter.
 * Maps FDE ontology datasets, custom tools, workflow/app publishing, and blocking chat
 * to Dify v1 REST endpoints while enforcing BasePlatformAdapter protectedDomains hard blocks.
 */
export class DifyAdapter extends BasePlatformAdapter {
  readonly type = 'dify'
  private readonly baseUrl: string
  private readonly apiKey: string
  private readonly mapping: OpenApiMappingConfig
  private readonly workspacePath: string | undefined
  private readonly fetchImpl: typeof fetch

  constructor(config: DifyAdapterConfig) {
    super(config.protectedDomains ?? [])
    assertSafeIntranetUrl(config.baseUrl)
    this.baseUrl = config.baseUrl.replace(/\/+$/, '')
    this.apiKey = config.apiKey ?? ''
    this.mapping = {
      ...DIFY_DEFAULT_MAPPING,
      ...(config.mapping ?? {}),
    }
    this.workspacePath = config.workspacePath
    this.fetchImpl = config.fetchImpl ?? fetch
  }

  capabilities(): AdapterCapabilities {
    return {
      schemaSync: true,
      skillSync: true,
      toolSync: true,
      agentSync: true,
      chatInvoke: true,
      runMonitor: true,
    }
  }

  private buildUrl(endpointPath: string): string {
    const clean = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`
    const full = `${this.baseUrl}${clean}`
    assertSafeIntranetUrl(full)
    return full
  }

  private headers(): Record<string, string> {
    return {
      'content-type': 'application/json',
      ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
    }
  }

  async testConnection(): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const startedAt = Date.now()
    const probePath = this.mapping.schemaHealth?.path ?? '/v1/datasets'
    try {
      const res = await this.fetchImpl(this.buildUrl(probePath), {
        method: 'GET',
        headers: this.headers(),
        redirect: 'error',
      })
      return {
        ok: res.status >= 200 && res.status < 500,
        latencyMs: Date.now() - startedAt,
        message: `Dify 企业版端点 (${probePath}) 响应 HTTP ${res.status}`,
      }
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        message: err instanceof Error ? err.message : String(err),
      }
    }
  }

  async checkSchemaHealth(domainId: string): Promise<{ score: number; errors: string[]; warnings: string[] }> {
    const probePath = this.mapping.schemaHealth?.path ?? '/v1/datasets'
    const res = await this.fetchImpl(
      `${this.buildUrl(probePath)}?keyword=${encodeURIComponent(domainId)}`,
      {
        method: 'GET',
        headers: this.headers(),
        redirect: 'error',
      },
    )
    if (!res.ok) {
      return { score: 0, errors: [`Dify 知识库体检失败 HTTP ${res.status}`], warnings: [] }
    }
    const json = (await res.json().catch(() => ({}))) as {
      data?: unknown[]
      score?: number
      errors?: string[]
      warnings?: string[]
    }
    return {
      score: typeof json.score === 'number' ? json.score : 95,
      errors: Array.isArray(json.errors) ? json.errors : [],
      warnings: Array.isArray(json.warnings) ? json.warnings : [],
    }
  }

  async syncOntology(
    domainId: string,
    _bundleZipPath: string,
    note: string,
  ): Promise<{ ok: boolean; version?: string }> {
    const safeDomainId = this.assertDomainWritable(domainId, 'syncOntology')
    const endpoint = this.mapping.syncOntology?.path ?? '/v1/datasets/import'
    const res = await this.fetchImpl(this.buildUrl(endpoint), {
      method: this.mapping.syncOntology?.method ?? 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        dataset_id: safeDomainId,
        memo: note,
        indexing_technique: 'high_quality',
      }),
      redirect: 'error',
    })
    const json = (await res.json().catch(() => ({}))) as { batch?: string; version?: string }
    const version = json.batch ?? json.version
    return { ok: res.ok, ...(typeof version === 'string' ? { version } : {}) }
  }

  async syncSkill(
    skillSlug: string,
    _textZipPath: string,
    meta: { label: string; category: string; version: string; ontoDeps: string[]; skillDir?: string },
  ): Promise<{ ok: boolean; skippedBinary?: string[]; includedCount?: number }> {
    const textFilter = meta.skillDir ? filterUtf8TextFiles(meta.skillDir) : { included: [], skippedBinary: [] }
    const res = await this.fetchImpl(this.buildUrl('/v1/tools/custom/register'), {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        tool_name: skillSlug,
        label: meta.label,
        category: meta.category,
        version: meta.version,
        onto_deps: meta.ontoDeps,
        files: textFilter.included,
      }),
      redirect: 'error',
    })
    return {
      ok: res.ok,
      includedCount: textFilter.included.length,
      skippedBinary: textFilter.skippedBinary,
    }
  }

  async registerTool(tool: {
    id: string
    name: string
    kind: 'http' | 'mcp'
    endpointJson: string
    description: string
  }): Promise<{ ok: boolean }> {
    const res = await this.fetchImpl(this.buildUrl('/v1/tools/custom/register'), {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        provider_id: tool.id,
        tool_name: tool.name,
        protocol: tool.kind,
        schema: tool.endpointJson,
        description: tool.description,
      }),
      redirect: 'error',
    })
    return { ok: res.ok }
  }

  async upsertAgent(agent: {
    key?: string
    name: string
    prompt: string
    caps: string[]
    tools: string[]
    model: string
    status: 'active' | 'disabled'
  }): Promise<{ key: string }> {
    const res = await this.fetchImpl(this.buildUrl('/v1/apps/publish'), {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        app_code: agent.key ?? agent.name,
        app_name: agent.name,
        system_prompt: agent.prompt,
        skills: agent.caps,
        tools: agent.tools,
        model: agent.model,
        status: agent.status,
      }),
      redirect: 'error',
    })
    const json = (await res.json().catch(() => ({}))) as { app_id?: string; key?: string }
    return { key: json.app_id ?? json.key ?? agent.key ?? agent.name }
  }

  async invokeChat(input: { agentKey: string; question: string; conversationId?: string }): Promise<{
    httpStatus: number
    elapsedMs: number
    answer: string
    runId?: string
  }> {
    const endpoint = this.mapping.chatInvoke?.path ?? '/v1/chat-messages'
    const startedAt = Date.now()
    const res = await this.fetchImpl(this.buildUrl(endpoint), {
      method: this.mapping.chatInvoke?.method ?? 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        inputs: { agent: input.agentKey },
        query: input.question,
        response_mode: 'blocking',
        user: 'fde-workbench',
        ...(input.conversationId ? { conversation_id: input.conversationId } : {}),
      }),
      redirect: 'error',
    })
    const elapsedMs = Date.now() - startedAt
    const json = (await res.json().catch(() => ({}))) as {
      answer?: string
      message_id?: string
      runId?: string
    }
    const runId = json.message_id ?? json.runId
    return {
      httpStatus: res.status,
      elapsedMs,
      answer: typeof json.answer === 'string' ? json.answer : JSON.stringify(json),
      ...(typeof runId === 'string' ? { runId } : {}),
    }
  }

  async fetchLatestMonitor(agentKey: string): Promise<{
    durationMs?: number
    toolCount?: number
    avgDurationMs?: number
    p95DurationMs?: number
  }> {
    const endpoint = this.mapping.runMonitor?.path ?? '/v1/messages'
    const res = await this.fetchImpl(
      `${this.buildUrl(endpoint)}?user=fde-workbench&agent=${encodeURIComponent(agentKey)}&limit=10`,
      {
        method: 'GET',
        headers: this.headers(),
        redirect: 'error',
      },
    )
    if (!res.ok) return {}
    const json = (await res.json().catch(() => ({}))) as {
      durationMs?: number
      avgDurationMs?: number
      p95DurationMs?: number
      toolCount?: number
    }
    return {
      ...(typeof json.durationMs === 'number' ? { durationMs: json.durationMs } : {}),
      ...(typeof json.toolCount === 'number' ? { toolCount: json.toolCount } : {}),
      ...(typeof json.avgDurationMs === 'number' ? { avgDurationMs: json.avgDurationMs } : {}),
      ...(typeof json.p95DurationMs === 'number' ? { p95DurationMs: json.p95DurationMs } : {}),
    }
  }

  async exportOfflineBundle(outputDir: string): Promise<{ files: string[]; manifestPath: string }> {
    const offline = new OfflineBundleAdapter({
      workspacePath: this.workspacePath ?? outputDir,
      protectedDomains: Array.from(this.protectedDomains),
    })
    return offline.exportOfflineBundle(outputDir)
  }
}
