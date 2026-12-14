export interface AdapterCapabilities {
  schemaSync: boolean
  skillSync: boolean
  toolSync: boolean
  agentSync: boolean
  chatInvoke: boolean
  runMonitor: boolean
}

export class ProtectedDomainError extends Error {
  readonly code = 'PROTECTED_DOMAIN_WRITE_BLOCKED'
  readonly domainId: string

  constructor(domainId: string, operation = 'write') {
    super(
      `[只读保护红线拦截] 本体域 "${domainId}" 处于 protectedDomains 只读保护清单中，禁止执行 ${operation} 写操作。请在独立副本域（如 ${domainId}_dw）完成变更。`,
    )
    this.name = 'ProtectedDomainError'
    this.domainId = domainId
  }
}

export interface IPlatformAdapter {
  readonly type: string
  capabilities(): AdapterCapabilities

  testConnection(): Promise<{ ok: boolean; latencyMs: number; message: string }>
  checkSchemaHealth?(domainId: string): Promise<{ score: number; errors: string[]; warnings: string[] }>
  listSkillsMeta?(): Promise<Record<string, { status: string; ontoDeps: string[]; version?: string }>>
  listAgents?(): Promise<Array<{ key: string; name: string; status: string; tools: string[]; caps: string[] }>>

  syncOntology?(domainId: string, bundleZipPath: string, note: string): Promise<{ ok: boolean; version?: string }>
  syncSkill?(
    skillSlug: string,
    textZipPath: string,
    meta: { label: string; category: string; version: string; ontoDeps: string[] },
  ): Promise<{ ok: boolean }>
  registerTool?(tool: {
    id: string
    name: string
    kind: 'http' | 'mcp'
    endpointJson: string
    description: string
  }): Promise<{ ok: boolean }>
  upsertAgent?(agent: {
    key?: string
    name: string
    prompt: string
    caps: string[]
    tools: string[]
    model: string
    status: 'active' | 'disabled'
  }): Promise<{ key: string }>

  invokeChat(input: { agentKey: string; question: string; conversationId?: string }): Promise<{
    httpStatus: number
    elapsedMs: number
    answer: string
    runId?: string
    drafts?: unknown[]
    reportFiles?: string[]
  }>
  fetchLatestMonitor?(agentKey: string): Promise<{
    durationMs?: number
    toolCount?: number
    avgDurationMs?: number
    p95DurationMs?: number
  }>

  exportOfflineBundle(outputDir: string): Promise<{ files: string[]; manifestPath: string }>
}

export abstract class BasePlatformAdapter implements IPlatformAdapter {
  abstract readonly type: string
  protected readonly protectedDomains: ReadonlySet<string>

  constructor(protectedDomains: string[] = []) {
    const envProtected = (process.env.FDE_PROTECTED_DOMAINS ?? '')
      .split(',')
      .map((d) => d.trim())
      .filter(Boolean)
    this.protectedDomains = new Set([
      ...envProtected,
      ...protectedDomains.map((d) => d.trim()).filter(Boolean),
    ])
  }

  /**
   * Hard write guard: rejects empty domainId and blocks any write operation
   * targeting a protected domain (e.g. ipc_mfg_dd). Returns normalized domainId.
   */
  protected assertDomainWritable(domainId: string, operation = 'syncOntology'): string {
    const normalized = domainId.trim()
    if (!normalized) {
      throw new ProtectedDomainError('(empty)', operation)
    }
    if (this.protectedDomains.has(normalized)) {
      throw new ProtectedDomainError(normalized, operation)
    }
    return normalized
  }

  abstract capabilities(): AdapterCapabilities
  abstract testConnection(): Promise<{ ok: boolean; latencyMs: number; message: string }>
  abstract invokeChat(input: { agentKey: string; question: string; conversationId?: string }): Promise<{
    httpStatus: number
    elapsedMs: number
    answer: string
    runId?: string
    drafts?: unknown[]
    reportFiles?: string[]
  }>
  abstract exportOfflineBundle(outputDir: string): Promise<{ files: string[]; manifestPath: string }>
}
