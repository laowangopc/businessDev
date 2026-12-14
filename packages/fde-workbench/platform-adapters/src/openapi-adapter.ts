import { assertSafeIntranetUrl } from '@deepseek-ai/dsh-fde-workbench-core'
import { BasePlatformAdapter, type AdapterCapabilities } from './interface.ts'
import { OfflineBundleAdapter } from './offline-adapter.ts'

export interface OpenApiEndpointBinding {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH'
  path: string
  /** Dot-path mapping from standard input fields to target JSON body fields */
  requestMap?: Record<string, string>
  /** Dot-path mapping from target JSON response to standard output fields */
  responseMap?: Record<string, string>
}

export interface OpenApiMappingConfig {
  chatInvoke?: OpenApiEndpointBinding
  schemaHealth?: OpenApiEndpointBinding
  syncOntology?: OpenApiEndpointBinding
  runMonitor?: OpenApiEndpointBinding
}

export interface OpenApiGenericAdapterConfig {
  baseUrl: string
  bearerToken?: string
  mapping: OpenApiMappingConfig
  protectedDomains?: string[]
  workspacePath?: string
  fetchImpl?: typeof fetch
}

function getByDotPath(obj: unknown, dotPath: string): unknown {
  if (!obj || typeof obj !== 'object') return undefined
  const parts = dotPath.split('.').filter(Boolean)
  let cur: unknown = obj
  for (const p of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[p]
  }
  return cur
}

function setByDotPath(target: Record<string, unknown>, dotPath: string, value: unknown): void {
  const parts = dotPath.split('.').filter(Boolean)
  if (parts.length === 0) return
  let cur = target
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i]!
    if (p === '__proto__' || p === 'constructor' || p === 'prototype') return
    if (typeof cur[p] !== 'object' || cur[p] === null) cur[p] = {}
    cur = cur[p] as Record<string, unknown>
  }
  const last = parts[parts.length - 1]!
  if (last === '__proto__' || last === 'constructor' || last === 'prototype') return
  cur[last] = value
}

/**
 * Generic third-party cognitive platform adapter (Dify / Bailian / In-house platforms)
 * driven by declarative OpenAPI endpoint & field-path mappings.
 */
export class OpenApiGenericAdapter extends BasePlatformAdapter {
  readonly type = 'openapi_generic'
  private readonly baseUrl: string
  private readonly bearerToken: string
  private readonly mapping: OpenApiMappingConfig
  private readonly workspacePath: string | undefined
  private readonly fetchImpl: typeof fetch

  constructor(config: OpenApiGenericAdapterConfig) {
    super(config.protectedDomains ?? [])
    assertSafeIntranetUrl(config.baseUrl)
    this.baseUrl = config.baseUrl.replace(/\/+$/, '')
    this.bearerToken = config.bearerToken ?? ''
    this.mapping = config.mapping
    this.workspacePath = config.workspacePath
    this.fetchImpl = config.fetchImpl ?? fetch
  }

  capabilities(): AdapterCapabilities {
    return {
      schemaSync: Boolean(this.mapping.syncOntology),
      skillSync: false,
      toolSync: false,
      agentSync: false,
      chatInvoke: Boolean(this.mapping.chatInvoke),
      runMonitor: Boolean(this.mapping.runMonitor),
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
      ...(this.bearerToken ? { authorization: `Bearer ${this.bearerToken}` } : {}),
    }
  }

  async testConnection(): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const startedAt = Date.now()
    const probePath = this.mapping.schemaHealth?.path ?? this.mapping.chatInvoke?.path ?? '/'
    try {
      const res = await this.fetchImpl(this.buildUrl(probePath), {
        method: 'GET',
        headers: this.headers(),
        redirect: 'error',
      })
      return {
        ok: res.status >= 200 && res.status < 500,
        latencyMs: Date.now() - startedAt,
        message: `OpenAPI 端点响应 HTTP ${res.status}`,
      }
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        message: err instanceof Error ? err.message : String(err),
      }
    }
  }

  async syncOntology(
    domainId: string,
    _bundleZipPath: string,
    note: string,
  ): Promise<{ ok: boolean; version?: string }> {
    const safeDomainId = this.assertDomainWritable(domainId, 'syncOntology')
    const binding = this.mapping.syncOntology
    if (!binding) {
      throw new Error('当前 OpenApiGenericAdapter 未配置 syncOntology 端点映射')
    }
    const payload: Record<string, unknown> = {}
    const reqMap = binding.requestMap ?? { domainId: 'domainId', note: 'note' }
    if (reqMap.domainId) setByDotPath(payload, reqMap.domainId, safeDomainId)
    if (reqMap.note) setByDotPath(payload, reqMap.note, note)

    const res = await this.fetchImpl(this.buildUrl(binding.path), {
      method: binding.method,
      headers: this.headers(),
      body: JSON.stringify(payload),
      redirect: 'error',
    })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    const version = binding.responseMap?.version
      ? getByDotPath(json, binding.responseMap.version)
      : json.version
    return { ok: res.ok, ...(typeof version === 'string' ? { version } : {}) }
  }

  async invokeChat(input: { agentKey: string; question: string; conversationId?: string }): Promise<{
    httpStatus: number
    elapsedMs: number
    answer: string
    runId?: string
  }> {
    const binding = this.mapping.chatInvoke
    if (!binding) {
      return {
        httpStatus: 501,
        elapsedMs: 0,
        answer: '当前 OpenApiGenericAdapter 未配置 chatInvoke 映射',
      }
    }
    const payload: Record<string, unknown> = {}
    const reqMap = binding.requestMap ?? { agentKey: 'agent', question: 'query' }
    if (reqMap.agentKey) setByDotPath(payload, reqMap.agentKey, input.agentKey)
    if (reqMap.question) setByDotPath(payload, reqMap.question, input.question)
    if (reqMap.conversationId && input.conversationId) {
      setByDotPath(payload, reqMap.conversationId, input.conversationId)
    }

    const startedAt = Date.now()
    const res = await this.fetchImpl(this.buildUrl(binding.path), {
      method: binding.method,
      headers: this.headers(),
      body: JSON.stringify(payload),
      redirect: 'error',
    })
    const elapsedMs = Date.now() - startedAt
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    const answerPath = binding.responseMap?.answer ?? 'answer'
    const runIdPath = binding.responseMap?.runId ?? 'runId'
    const answerVal = getByDotPath(json, answerPath)
    const runIdVal = getByDotPath(json, runIdPath)
    return {
      httpStatus: res.status,
      elapsedMs,
      answer: typeof answerVal === 'string' ? answerVal : JSON.stringify(answerVal ?? ''),
      ...(typeof runIdVal === 'string' ? { runId: runIdVal } : {}),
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
