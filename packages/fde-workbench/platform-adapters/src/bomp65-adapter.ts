import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { BasePlatformAdapter, type AdapterCapabilities } from './interface.ts'

export interface Bomp65AdapterConfig {
  baseUrl: string
  adminJwt?: string
  openApiToken?: string
  protectedDomains?: string[]
  workspacePath?: string
  fetchImpl?: typeof fetch
}

/**
 * Filter out non-UTF-8 / binary files before uploading a skill package to BOMP 6.5.
 */
export function filterUtf8TextFiles(rootDir: string): { included: string[]; skippedBinary: string[] } {
  const included: string[] = []
  const skippedBinary: string[] = []
  const decoder = new TextDecoder('utf-8', { fatal: true })

  function walk(dir: string): void {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === '__pycache__' || ent.name === '.git' || ent.name === 'node_modules') continue
      const full = join(dir, ent.name)
      if (ent.isDirectory()) {
        walk(full)
      } else {
        const buf = readFileSync(full)
        const hasNullByte = buf.includes(0)
        if (hasNullByte) {
          skippedBinary.push(relative(rootDir, full))
          continue
        }
        try {
          decoder.decode(buf)
          included.push(relative(rootDir, full))
        } catch {
          skippedBinary.push(relative(rootDir, full))
        }
      }
    }
  }

  if (existsSync(rootDir)) walk(rootDir)
  return { included, skippedBinary }
}

export class Bomp65Adapter extends BasePlatformAdapter {
  readonly type = 'bomp65'
  private readonly baseUrl: string
  private adminJwt: string
  private readonly openApiToken: string
  private readonly workspacePath: string | undefined
  private readonly fetchImpl: typeof fetch

  constructor(config: Bomp65AdapterConfig) {
    super(config.protectedDomains ?? [])
    this.baseUrl = config.baseUrl.replace(/\/+$/, '')
    this.adminJwt = config.adminJwt ?? ''
    this.openApiToken = config.openApiToken ?? ''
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

  private adminHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      ...(this.adminJwt ? { authorization: `Bearer ${this.adminJwt}` } : {}),
      ...(extra ?? {}),
    }
  }

  async loginAdmin(username: string, password: string): Promise<{ ok: boolean; hasToken: boolean }> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, password }),
    })
    const json = (await res.json().catch(() => ({}))) as { token?: string; access_token?: string }
    const token = json.token ?? json.access_token ?? ''
    if (res.ok && token) {
      this.adminJwt = token
    }
    return { ok: res.ok && Boolean(token), hasToken: Boolean(this.adminJwt) }
  }

  async listSkillsMeta(): Promise<{ ok: boolean; skills: unknown[] }> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/skills`, {
      method: 'GET',
      headers: this.adminHeaders(),
    })
    const json = (await res.json().catch(() => ({}))) as { skills?: unknown[]; items?: unknown[] }
    const skills = Array.isArray(json)
      ? json
      : Array.isArray(json.skills)
        ? json.skills
        : Array.isArray(json.items)
          ? json.items
          : []
    return { ok: res.ok, skills }
  }

  async listAgents(): Promise<{ ok: boolean; agents: unknown[] }> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/experts`, {
      method: 'GET',
      headers: this.adminHeaders(),
    })
    const json = (await res.json().catch(() => ({}))) as { experts?: unknown[]; items?: unknown[] }
    const agents = Array.isArray(json)
      ? json
      : Array.isArray(json.experts)
        ? json.experts
        : Array.isArray(json.items)
          ? json.items
          : []
    return { ok: res.ok, agents }
  }

  async testConnection(): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const startedAt = Date.now()
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/api/skills`, {
        method: 'GET',
        headers: this.adminHeaders(),
      })
      const latencyMs = Date.now() - startedAt
      return {
        ok: res.status >= 200 && res.status < 400,
        latencyMs,
        message: `BOMP 6.5 响应 HTTP ${res.status}`,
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
    const res = await this.fetchImpl(
      `${this.baseUrl}/api/schema/check?ont=${encodeURIComponent(domainId)}`,
      { method: 'GET', headers: this.adminHeaders() },
    )
    const data = (await res.json().catch(() => ({}))) as {
      score?: number
      errors?: string[]
      warnings?: string[]
    }
    return {
      score: data.score ?? (res.ok ? 100 : 0),
      errors: Array.isArray(data.errors) ? data.errors : res.ok ? [] : [`HTTP ${res.status}`],
      warnings: Array.isArray(data.warnings) ? data.warnings : [],
    }
  }

  async syncOntology(
    domainId: string,
    bundleZipPath: string,
    note: string,
  ): Promise<{ ok: boolean; version?: string }> {
    // Hard write guard: throws ProtectedDomainError before any network call
    const safeDomainId = this.assertDomainWritable(domainId, 'syncOntology')

    const form = new FormData()
    form.set('ont', safeDomainId)
    form.set('note', note)
    if (bundleZipPath && existsSync(bundleZipPath)) {
      const bytes = readFileSync(bundleZipPath)
      form.set('file', new Blob([bytes]), `${safeDomainId}.zip`)
    }
    const res = await this.fetchImpl(`${this.baseUrl}/api/ontadmin/import`, {
      method: 'POST',
      headers: this.adminHeaders(),
      body: form,
    })
    const json = (await res.json().catch(() => ({}))) as { version?: string }
    return { ok: res.ok, ...(json.version ? { version: json.version } : {}) }
  }

  async syncSkill(
    skillSlug: string,
    textZipPath: string,
    meta: { label: string; category: string; version: string; ontoDeps: string[]; skillDir?: string },
  ): Promise<{ ok: boolean; includedCount?: number; skippedBinary?: string[] }> {
    let filtered: { included: string[]; skippedBinary: string[] } | null = null
    if (meta.skillDir && existsSync(meta.skillDir)) {
      filtered = filterUtf8TextFiles(meta.skillDir)
    }

    const form = new FormData()
    form.set('slug', skillSlug)
    if (filtered) {
      form.set('manifest', JSON.stringify({ included: filtered.included, skippedBinary: filtered.skippedBinary }))
    }
    if (textZipPath && existsSync(textZipPath)) {
      const bytes = readFileSync(textZipPath)
      form.set('file', new Blob([bytes]), `${skillSlug}.zip`)
    }
    const importRes = await this.fetchImpl(`${this.baseUrl}/api/skills/import`, {
      method: 'POST',
      headers: this.adminHeaders(),
      body: form,
    })
    if (!importRes.ok) {
      return {
        ok: false,
        ...(filtered ? { includedCount: filtered.included.length, skippedBinary: filtered.skippedBinary } : {}),
      }
    }

    const metaRes = await this.fetchImpl(
      `${this.baseUrl}/api/skills/${encodeURIComponent(skillSlug)}/meta`,
      {
        method: 'PATCH',
        headers: this.adminHeaders({ 'content-type': 'application/json' }),
        body: JSON.stringify({
          label: meta.label,
          category: meta.category,
          version: meta.version,
          ontoDeps: meta.ontoDeps,
          status: 'online',
        }),
      },
    )
    return {
      ok: metaRes.ok,
      ...(filtered ? { includedCount: filtered.included.length, skippedBinary: filtered.skippedBinary } : {}),
    }
  }

  async registerTool(tool: {
    id: string
    name: string
    kind: 'http' | 'mcp'
    endpointJson: string
    description: string
  }): Promise<{ ok: boolean }> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/tools`, {
      method: 'POST',
      headers: this.adminHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({
        id: tool.id,
        name: tool.name,
        kind: tool.kind,
        endpoint: tool.endpointJson,
        description: tool.description,
      }),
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
    if (agent.key) {
      // BOMP 6.5 constraint: switch active agent to draft -> update -> restore status
      await this.fetchImpl(`${this.baseUrl}/api/experts/${encodeURIComponent(agent.key)}`, {
        method: 'PATCH',
        headers: this.adminHeaders({ 'content-type': 'application/json' }),
        body: JSON.stringify({ status: 'draft' }),
      })
      await this.fetchImpl(`${this.baseUrl}/api/experts/${encodeURIComponent(agent.key)}`, {
        method: 'PATCH',
        headers: this.adminHeaders({ 'content-type': 'application/json' }),
        body: JSON.stringify({
          name: agent.name,
          prompt: agent.prompt,
          caps: agent.caps,
          tools: agent.tools,
          model: agent.model,
        }),
      })
      await this.fetchImpl(`${this.baseUrl}/api/experts/${encodeURIComponent(agent.key)}`, {
        method: 'PATCH',
        headers: this.adminHeaders({ 'content-type': 'application/json' }),
        body: JSON.stringify({ status: agent.status }),
      })
      return { key: agent.key }
    }

    const createRes = await this.fetchImpl(`${this.baseUrl}/api/experts`, {
      method: 'POST',
      headers: this.adminHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify(agent),
    })
    const created = (await createRes.json().catch(() => ({}))) as { key?: string }
    return { key: created.key ?? agent.name }
  }

  async invokeChat(input: { agentKey: string; question: string; conversationId?: string }): Promise<{
    httpStatus: number
    elapsedMs: number
    answer: string
    runId?: string
    drafts?: unknown[]
    reportFiles?: string[]
  }> {
    const startedAt = Date.now()
    const res = await this.fetchImpl(`${this.baseUrl}/api/open/v1/agent/chat`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(this.openApiToken ? { authorization: `Bearer ${this.openApiToken}` } : {}),
      },
      // BOMP 6.5 Open API strict payload: only { agent, question }
      body: JSON.stringify({ agent: input.agentKey, question: input.question }),
    })
    const elapsedMs = Date.now() - startedAt
    const json = (await res.json().catch(() => ({}))) as {
      answer?: string
      content?: string
      runId?: string
      drafts?: unknown[]
      reportFiles?: string[]
    }
    return {
      httpStatus: res.status,
      elapsedMs,
      answer: json.answer ?? json.content ?? '',
      ...(json.runId ? { runId: json.runId } : {}),
      ...(json.drafts ? { drafts: json.drafts } : {}),
      ...(json.reportFiles ? { reportFiles: json.reportFiles } : {}),
    }
  }

  async fetchLatestMonitor(agentKey: string): Promise<{
    durationMs?: number
    toolCount?: number
    avgDurationMs?: number
    p95DurationMs?: number
  }> {
    const res = await this.fetchImpl(
      `${this.baseUrl}/api/experts/${encodeURIComponent(agentKey)}/monitor?page=1&pageSize=1`,
      { method: 'GET', headers: this.adminHeaders() },
    )
    const json = (await res.json().catch(() => ({}))) as {
      summary?: {
        latest?: { durationMs?: number; toolCount?: number }
        avgDurationMs?: number
        p95DurationMs?: number
      }
    }
    const latest = json.summary?.latest
    return {
      ...(latest?.durationMs !== undefined ? { durationMs: latest.durationMs } : {}),
      ...(latest?.toolCount !== undefined ? { toolCount: latest.toolCount } : {}),
      ...(json.summary?.avgDurationMs !== undefined ? { avgDurationMs: json.summary.avgDurationMs } : {}),
      ...(json.summary?.p95DurationMs !== undefined ? { p95DurationMs: json.summary.p95DurationMs } : {}),
    }
  }

  async exportOfflineBundle(outputDir: string): Promise<{ files: string[]; manifestPath: string }> {
    mkdirSync(outputDir, { recursive: true })
    const manifestPath = join(outputDir, 'manifest.json')
    const manifest = {
      adapterType: this.type,
      exportedAt: new Date().toISOString(),
      workspacePath: this.workspacePath ?? null,
      protectedDomains: Array.from(this.protectedDomains),
    }
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
    return { files: [manifestPath], manifestPath }
  }
}
