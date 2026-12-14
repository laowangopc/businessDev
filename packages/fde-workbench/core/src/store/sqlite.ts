import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type {
  AdapterType,
  FdeGateRunRecord,
  FdeGuardrailEventRecord,
  FdeLlmProfileRecord,
  FdePassKRunRecord,
  FdePlatformConnectionRecord,
  FdeProjectRecord,
  FdeRuntimeTraceRecord,
  FdeStagingDiffRecord,
  GateLevel,
  LlmCapabilities,
  LlmProvider,
  LlmRole,
  ProjectLifecycleStatus,
  ProjectRiskLevel,
  StagingDiffStatus,
} from '../types.ts'

const DDL_SQL = `
CREATE TABLE IF NOT EXISTS fde_projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  workspace_path TEXT NOT NULL,
  active_branch TEXT NOT NULL DEFAULT 'main',
  workbench_eval_project_id TEXT,
  status TEXT NOT NULL DEFAULT 'building',
  risk_level TEXT NOT NULL DEFAULT 'medium',
  remarks TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fde_llm_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  provider TEXT NOT NULL,
  base_url TEXT NOT NULL,
  model_name TEXT NOT NULL,
  credential_ref TEXT NOT NULL,
  capabilities_json TEXT,
  last_probed_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fde_platform_connections (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  adapter_type TEXT NOT NULL,
  base_url TEXT,
  api_spec_path TEXT,
  mapping_config_json TEXT,
  credential_ref TEXT,
  protected_domains_json TEXT DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fde_gate_runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  branch_name TEXT NOT NULL,
  commit_sha TEXT,
  gate_level TEXT NOT NULL,
  passed INTEGER NOT NULL,
  summary_json TEXT NOT NULL,
  report_path TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fde_staging_diffs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  agent_slug TEXT NOT NULL,
  skill_slug TEXT,
  original_draft_json TEXT NOT NULL,
  human_edited_json TEXT NOT NULL,
  diff_summary TEXT NOT NULL,
  extracted_rule_id TEXT,
  promoted_case_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fde_idempotency_keys (
  scope TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (scope, idempotency_key)
);

CREATE TABLE IF NOT EXISTS fde_runtime_traces (
  id TEXT PRIMARY KEY,
  trace_id TEXT NOT NULL,
  span_id TEXT NOT NULL,
  parent_span_id TEXT,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL,
  service_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ok',
  start_time_ms INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  attributes_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fde_runtime_traces_project ON fde_runtime_traces(project_id, start_time_ms DESC);

CREATE TABLE IF NOT EXISTS fde_guardrail_events (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  trace_id TEXT,
  stage TEXT NOT NULL,
  rule_code TEXT NOT NULL,
  action TEXT NOT NULL,
  redacted_summary TEXT NOT NULL,
  duration_ms REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fde_guardrail_events_project ON fde_guardrail_events(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS fde_pass_k_runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  k INTEGER NOT NULL DEFAULT 3,
  total_cases INTEGER NOT NULL DEFAULT 0,
  pass_at_k_pct REAL NOT NULL DEFAULT 0,
  pass_pow_k_pct REAL NOT NULL DEFAULT 0,
  threshold_pct REAL NOT NULL DEFAULT 95,
  meets_threshold INTEGER NOT NULL DEFAULT 0,
  unstable_cases_json TEXT NOT NULL DEFAULT '[]',
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fde_pass_k_runs_project ON fde_pass_k_runs(project_id, created_at DESC);
`

export class FdeWorkbenchStore {
  private readonly db: DatabaseSync

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true })
    }
    this.db = new DatabaseSync(dbPath)
    this.db.exec('PRAGMA journal_mode = WAL;')
    this.db.exec('PRAGMA busy_timeout = 5000;')
    this.db.exec('PRAGMA foreign_keys = ON;')
    this.db.exec(DDL_SQL)
    this.migrateProjectMetaColumns()
  }

  private migrateProjectMetaColumns(): void {
    const cols = this.db
      .prepare('PRAGMA table_info(fde_projects)')
      .all() as unknown as Array<{ name: string }>
    const names = new Set(cols.map((c) => c.name))
    if (!names.has('status')) {
      this.db.exec("ALTER TABLE fde_projects ADD COLUMN status TEXT NOT NULL DEFAULT 'building'")
    }
    if (!names.has('risk_level')) {
      this.db.exec("ALTER TABLE fde_projects ADD COLUMN risk_level TEXT NOT NULL DEFAULT 'medium'")
    }
    if (!names.has('remarks')) {
      this.db.exec('ALTER TABLE fde_projects ADD COLUMN remarks TEXT')
    }
  }

  close(): void {
    this.db.close()
  }

  // ── fde_projects ──────────────────────────────────────────────────────────

  listProjects(): FdeProjectRecord[] {
    return this.db
      .prepare('SELECT * FROM fde_projects ORDER BY updated_at DESC')
      .all() as unknown as FdeProjectRecord[]
  }

  getProject(idOrSlug: string): FdeProjectRecord | null {
    const row = this.db
      .prepare('SELECT * FROM fde_projects WHERE id = ? OR slug = ? LIMIT 1')
      .get(idOrSlug, idOrSlug)
    return (row as unknown as FdeProjectRecord | undefined) ?? null
  }

  createProject(input: {
    slug: string
    name: string
    workspacePath: string
    activeBranch?: string
    workbenchEvalProjectId?: string | null
    status?: ProjectLifecycleStatus
    riskLevel?: ProjectRiskLevel
    remarks?: string | null
  }): FdeProjectRecord {
    const now = new Date().toISOString()
    const id = `proj_${randomUUID().replace(/-/g, '').slice(0, 12)}`
    const activeBranch = input.activeBranch ?? 'main'
    const evalProjectId = input.workbenchEvalProjectId ?? null
    const status = input.status ?? 'building'
    const riskLevel = input.riskLevel ?? 'medium'
    const remarks = input.remarks ?? null
    this.db
      .prepare(
        `INSERT INTO fde_projects (id, slug, name, workspace_path, active_branch, workbench_eval_project_id, status, risk_level, remarks, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.slug,
        input.name,
        input.workspacePath,
        activeBranch,
        evalProjectId,
        status,
        riskLevel,
        remarks,
        now,
        now,
      )
    return this.getProject(id)!
  }

  updateProject(
    idOrSlug: string,
    patch: {
      name?: string
      activeBranch?: string
      workbenchEvalProjectId?: string | null
      status?: ProjectLifecycleStatus
      riskLevel?: ProjectRiskLevel
      remarks?: string | null
    },
  ): FdeProjectRecord | null {
    const existing = this.getProject(idOrSlug)
    if (!existing) return null
    const now = new Date().toISOString()
    this.db
      .prepare(
        `UPDATE fde_projects
         SET name = ?, active_branch = ?, workbench_eval_project_id = ?, status = ?, risk_level = ?, remarks = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.name ?? existing.name,
        patch.activeBranch ?? existing.active_branch,
        patch.workbenchEvalProjectId !== undefined
          ? patch.workbenchEvalProjectId
          : existing.workbench_eval_project_id,
        patch.status ?? existing.status ?? 'building',
        patch.riskLevel ?? existing.risk_level ?? 'medium',
        patch.remarks !== undefined ? patch.remarks : (existing.remarks ?? null),
        now,
        existing.id,
      )
    return this.getProject(existing.id)
  }

  deleteProject(idOrSlug: string): boolean {
    const existing = this.getProject(idOrSlug)
    if (!existing) return false
    this.db.prepare('DELETE FROM fde_platform_connections WHERE project_id = ?').run(existing.id)
    this.db.prepare('DELETE FROM fde_gate_runs WHERE project_id = ?').run(existing.id)
    this.db.prepare('DELETE FROM fde_staging_diffs WHERE project_id = ?').run(existing.id)
    this.db.prepare('DELETE FROM fde_runtime_traces WHERE project_id = ?').run(existing.id)
    this.db.prepare('DELETE FROM fde_guardrail_events WHERE project_id = ?').run(existing.id)
    this.db.prepare('DELETE FROM fde_pass_k_runs WHERE project_id = ?').run(existing.id)
    const res = this.db.prepare('DELETE FROM fde_projects WHERE id = ?').run(existing.id)
    return Number(res.changes) > 0
  }

  updateProjectBranch(projectId: string, activeBranch: string): FdeProjectRecord | null {
    const now = new Date().toISOString()
    this.db
      .prepare('UPDATE fde_projects SET active_branch = ?, updated_at = ? WHERE id = ?')
      .run(activeBranch, now, projectId)
    return this.getProject(projectId)
  }

  updateProjectEvalLink(projectId: string, workbenchEvalProjectId: string): FdeProjectRecord | null {
    const now = new Date().toISOString()
    this.db
      .prepare('UPDATE fde_projects SET workbench_eval_project_id = ?, updated_at = ? WHERE id = ?')
      .run(workbenchEvalProjectId, now, projectId)
    return this.getProject(projectId)
  }

  // ── fde_llm_profiles ──────────────────────────────────────────────────────

  listLlmProfiles(): FdeLlmProfileRecord[] {
    return this.db
      .prepare('SELECT * FROM fde_llm_profiles ORDER BY updated_at DESC')
      .all() as unknown as FdeLlmProfileRecord[]
  }

  getLlmProfile(id: string): FdeLlmProfileRecord | null {
    const row = this.db.prepare('SELECT * FROM fde_llm_profiles WHERE id = ?').get(id)
    return (row as unknown as FdeLlmProfileRecord | undefined) ?? null
  }

  createLlmProfile(input: {
    name: string
    role: LlmRole
    provider: LlmProvider
    baseUrl: string
    modelName: string
    credentialRef: string
  }): FdeLlmProfileRecord {
    const now = new Date().toISOString()
    const id = `llm_${randomUUID().replace(/-/g, '').slice(0, 12)}`
    this.db
      .prepare(
        `INSERT INTO fde_llm_profiles (id, name, role, provider, base_url, model_name, credential_ref, capabilities_json, last_probed_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`,
      )
      .run(id, input.name, input.role, input.provider, input.baseUrl, input.modelName, input.credentialRef, now)
    return this.getLlmProfile(id)!
  }

  updateLlmProfile(
    id: string,
    patch: {
      name?: string
      role?: LlmRole
      provider?: LlmProvider
      baseUrl?: string
      modelName?: string
      credentialRef?: string
    },
  ): FdeLlmProfileRecord | null {
    const existing = this.getLlmProfile(id)
    if (!existing) return null
    const now = new Date().toISOString()
    this.db
      .prepare(
        `UPDATE fde_llm_profiles
         SET name = ?, role = ?, provider = ?, base_url = ?, model_name = ?, credential_ref = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.name ?? existing.name,
        patch.role ?? existing.role,
        patch.provider ?? existing.provider,
        patch.baseUrl ?? existing.base_url,
        patch.modelName ?? existing.model_name,
        patch.credentialRef ?? existing.credential_ref,
        now,
        id,
      )
    return this.getLlmProfile(id)
  }

  deleteLlmProfile(id: string): boolean {
    const res = this.db.prepare('DELETE FROM fde_llm_profiles WHERE id = ?').run(id)
    return Number(res.changes) > 0
  }

  updateLlmProbeResult(id: string, capabilities: LlmCapabilities): FdeLlmProfileRecord | null {
    const now = new Date().toISOString()
    this.db
      .prepare(
        `UPDATE fde_llm_profiles SET capabilities_json = ?, last_probed_at = ?, updated_at = ? WHERE id = ?`,
      )
      .run(JSON.stringify(capabilities), now, now, id)
    return this.getLlmProfile(id)
  }

  // ── fde_platform_connections ──────────────────────────────────────────────

  listPlatformConnections(projectId: string): FdePlatformConnectionRecord[] {
    return this.db
      .prepare('SELECT * FROM fde_platform_connections WHERE project_id = ? ORDER BY updated_at DESC')
      .all(projectId) as unknown as FdePlatformConnectionRecord[]
  }

  getPlatformConnection(id: string): FdePlatformConnectionRecord | null {
    const row = this.db.prepare('SELECT * FROM fde_platform_connections WHERE id = ?').get(id)
    return (row as unknown as FdePlatformConnectionRecord | undefined) ?? null
  }

  getPlatformConnectionForProject(projectId: string, id: string): FdePlatformConnectionRecord | null {
    const row = this.db
      .prepare('SELECT * FROM fde_platform_connections WHERE id = ? AND project_id = ?')
      .get(id, projectId)
    return (row as unknown as FdePlatformConnectionRecord | undefined) ?? null
  }

  createPlatformConnection(input: {
    projectId: string
    adapterType: AdapterType
    baseUrl?: string | null
    apiSpecPath?: string | null
    mappingConfig?: Record<string, unknown> | null
    credentialRef?: string | null
    protectedDomains?: string[]
  }): FdePlatformConnectionRecord {
    const now = new Date().toISOString()
    const id = `conn_${randomUUID().replace(/-/g, '').slice(0, 12)}`
    this.db
      .prepare(
        `INSERT INTO fde_platform_connections
         (id, project_id, adapter_type, base_url, api_spec_path, mapping_config_json, credential_ref, protected_domains_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.adapterType,
        input.baseUrl ?? null,
        input.apiSpecPath ?? null,
        input.mappingConfig ? JSON.stringify(input.mappingConfig) : null,
        input.credentialRef ?? null,
        JSON.stringify(input.protectedDomains ?? []),
        now,
        now,
      )
    return this.getPlatformConnection(id)!
  }

  updatePlatformConnection(
    projectId: string,
    id: string,
    patch: {
      adapterType?: AdapterType
      baseUrl?: string | null
      apiSpecPath?: string | null
      mappingConfig?: Record<string, unknown> | null
      credentialRef?: string | null
      protectedDomains?: string[]
    },
  ): FdePlatformConnectionRecord | null {
    const existing = this.getPlatformConnectionForProject(projectId, id)
    if (!existing) return null
    const now = new Date().toISOString()
    this.db
      .prepare(
        `UPDATE fde_platform_connections
         SET adapter_type = ?, base_url = ?, api_spec_path = ?, mapping_config_json = ?, credential_ref = ?, protected_domains_json = ?, updated_at = ?
         WHERE id = ? AND project_id = ?`,
      )
      .run(
        patch.adapterType ?? existing.adapter_type,
        patch.baseUrl !== undefined ? patch.baseUrl : existing.base_url,
        patch.apiSpecPath !== undefined ? patch.apiSpecPath : existing.api_spec_path,
        patch.mappingConfig !== undefined
          ? patch.mappingConfig
            ? JSON.stringify(patch.mappingConfig)
            : null
          : existing.mapping_config_json,
        patch.credentialRef !== undefined ? patch.credentialRef : existing.credential_ref,
        patch.protectedDomains !== undefined
          ? JSON.stringify(patch.protectedDomains)
          : existing.protected_domains_json,
        now,
        id,
        projectId,
      )
    return this.getPlatformConnectionForProject(projectId, id)
  }

  deletePlatformConnection(projectId: string, id: string): boolean {
    const res = this.db
      .prepare('DELETE FROM fde_platform_connections WHERE id = ? AND project_id = ?')
      .run(id, projectId)
    return Number(res.changes) > 0
  }

  // ── fde_gate_runs ─────────────────────────────────────────────────────────

  listAllGateRuns(limit = 30): FdeGateRunRecord[] {
    return this.db
      .prepare('SELECT * FROM fde_gate_runs ORDER BY created_at DESC LIMIT ?')
      .all(limit) as unknown as FdeGateRunRecord[]
  }

  listGateRuns(projectId: string, gateLevel?: GateLevel): FdeGateRunRecord[] {
    if (gateLevel) {
      return this.db
        .prepare('SELECT * FROM fde_gate_runs WHERE project_id = ? AND gate_level = ? ORDER BY created_at DESC')
        .all(projectId, gateLevel) as unknown as FdeGateRunRecord[]
    }
    return this.db
      .prepare('SELECT * FROM fde_gate_runs WHERE project_id = ? ORDER BY created_at DESC')
      .all(projectId) as unknown as FdeGateRunRecord[]
  }

  recordGateRun(input: {
    projectId: string
    branchName: string
    commitSha?: string | null
    gateLevel: GateLevel
    passed: boolean
    summary: Record<string, unknown>
    reportPath?: string
  }): FdeGateRunRecord {
    const now = new Date().toISOString()
    const id = `gate_${randomUUID().replace(/-/g, '').slice(0, 12)}`
    this.db
      .prepare(
        `INSERT INTO fde_gate_runs
         (id, project_id, branch_name, commit_sha, gate_level, passed, summary_json, report_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.branchName,
        input.commitSha ?? null,
        input.gateLevel,
        input.passed ? 1 : 0,
        JSON.stringify(input.summary),
        input.reportPath ?? '',
        now,
      )
    const row = this.db.prepare('SELECT * FROM fde_gate_runs WHERE id = ?').get(id)
    return row as unknown as FdeGateRunRecord
  }

  // ── fde_staging_diffs ─────────────────────────────────────────────────────

  listStagingDiffs(projectId: string, status?: StagingDiffStatus): FdeStagingDiffRecord[] {
    if (status) {
      return this.db
        .prepare('SELECT * FROM fde_staging_diffs WHERE project_id = ? AND status = ? ORDER BY created_at DESC')
        .all(projectId, status) as unknown as FdeStagingDiffRecord[]
    }
    return this.db
      .prepare('SELECT * FROM fde_staging_diffs WHERE project_id = ? ORDER BY created_at DESC')
      .all(projectId) as unknown as FdeStagingDiffRecord[]
  }

  createStagingDiff(input: {
    projectId: string
    agentSlug: string
    skillSlug?: string | null
    originalDraft: unknown
    humanEdited: unknown
    diffSummary: string
  }): FdeStagingDiffRecord {
    const now = new Date().toISOString()
    const id = `diff_${randomUUID().replace(/-/g, '').slice(0, 12)}`
    this.db
      .prepare(
        `INSERT INTO fde_staging_diffs
         (id, project_id, agent_slug, skill_slug, original_draft_json, human_edited_json, diff_summary, extracted_rule_id, promoted_case_id, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'pending', ?)`,
      )
      .run(
        id,
        input.projectId,
        input.agentSlug,
        input.skillSlug ?? null,
        JSON.stringify(input.originalDraft),
        JSON.stringify(input.humanEdited),
        input.diffSummary,
        now,
      )
    const row = this.db.prepare('SELECT * FROM fde_staging_diffs WHERE id = ?').get(id)
    return row as unknown as FdeStagingDiffRecord
  }

  updateStagingDiffStatus(
    id: string,
    patch: { status: StagingDiffStatus; extractedRuleId?: string | null; promotedCaseId?: string | null },
  ): FdeStagingDiffRecord | null {
    this.db
      .prepare(
        `UPDATE fde_staging_diffs
         SET status = ?, extracted_rule_id = COALESCE(?, extracted_rule_id), promoted_case_id = COALESCE(?, promoted_case_id)
         WHERE id = ?`,
      )
      .run(patch.status, patch.extractedRuleId ?? null, patch.promotedCaseId ?? null, id)
    const row = this.db.prepare('SELECT * FROM fde_staging_diffs WHERE id = ?').get(id)
    return (row as unknown as FdeStagingDiffRecord | undefined) ?? null
  }

  // ── fde_idempotency_keys ──────────────────────────────────────────────────

  getIdempotentResponse(
    scope: string,
    idempotencyKey: string,
  ): { statusCode: number; payload: unknown; createdAt: string } | null {
    const row = this.db
      .prepare(
        'SELECT status_code, response_json, created_at FROM fde_idempotency_keys WHERE scope = ? AND idempotency_key = ? LIMIT 1',
      )
      .get(scope, idempotencyKey) as
      | { status_code: number; response_json: string; created_at: string }
      | undefined
    if (!row) return null
    try {
      return {
        statusCode: row.status_code,
        payload: JSON.parse(row.response_json),
        createdAt: row.created_at,
      }
    } catch {
      return null
    }
  }

  saveIdempotentResponse(
    scope: string,
    idempotencyKey: string,
    statusCode: number,
    payload: unknown,
  ): void {
    const now = new Date().toISOString()
    this.db
      .prepare(
        `INSERT OR IGNORE INTO fde_idempotency_keys (scope, idempotency_key, status_code, response_json, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(scope, idempotencyKey, statusCode, JSON.stringify(payload), now)
  }

  // ── fde_runtime_traces (Phase 4 OTLP span persistence) ────────────────────

  saveRuntimeTraceSpans(
    spans: ReadonlyArray<{
      traceId: string
      spanId: string
      parentSpanId?: string
      projectId: string
      name: string
      serviceName: string
      status: 'ok' | 'error'
      startTimeMs: number
      durationMs: number
      attributes?: Record<string, string | number | boolean>
    }>,
  ): number {
    if (spans.length === 0) return 0
    const stmt = this.db.prepare(
      `INSERT OR REPLACE INTO fde_runtime_traces
       (id, trace_id, span_id, parent_span_id, project_id, name, service_name, status, start_time_ms, duration_ms, attributes_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const now = new Date().toISOString()
    for (const sp of spans) {
      const id = `tr_${sp.traceId.slice(0, 12)}_${sp.spanId.slice(0, 12)}`
      stmt.run(
        id,
        sp.traceId,
        sp.spanId,
        sp.parentSpanId ?? null,
        sp.projectId,
        sp.name,
        sp.serviceName,
        sp.status,
        Math.round(sp.startTimeMs),
        Math.max(1, Math.round(sp.durationMs)),
        JSON.stringify(sp.attributes ?? {}),
        now,
      )
    }
    return spans.length
  }

  listRuntimeTraces(projectId?: string, limit = 60): FdeRuntimeTraceRecord[] {
    const safeLimit = Math.max(1, Math.min(200, limit))
    if (projectId) {
      return this.db
        .prepare(
          `SELECT * FROM fde_runtime_traces
           WHERE project_id = ? OR project_id = 'global'
           ORDER BY start_time_ms DESC LIMIT ?`,
        )
        .all(projectId, safeLimit) as unknown as FdeRuntimeTraceRecord[]
    }
    return this.db
      .prepare('SELECT * FROM fde_runtime_traces ORDER BY start_time_ms DESC LIMIT ?')
      .all(safeLimit) as unknown as FdeRuntimeTraceRecord[]
  }

  countRuntimeTraces(): number {
    const row = this.db.prepare('SELECT COUNT(*) as cnt FROM fde_runtime_traces').get() as
      | { cnt?: number }
      | undefined
    return Number(row?.cnt ?? 0)
  }

  // ── fde_guardrail_events (Phase 4 3-layer guardrail audit log) ────────────

  recordGuardrailEvent(input: {
    projectId: string
    traceId?: string | null
    stage: 'input' | 'tool' | 'output'
    ruleCode: string
    action: 'blocked' | 'redacted' | 'allow'
    redactedSummary: string
    durationMs: number
  }): FdeGuardrailEventRecord {
    const now = new Date().toISOString()
    const id = `grd_${randomUUID().replace(/-/g, '').slice(0, 12)}`
    this.db
      .prepare(
        `INSERT INTO fde_guardrail_events
         (id, project_id, trace_id, stage, rule_code, action, redacted_summary, duration_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.traceId ?? null,
        input.stage,
        input.ruleCode,
        input.action,
        input.redactedSummary,
        input.durationMs,
        now,
      )
    const row = this.db.prepare('SELECT * FROM fde_guardrail_events WHERE id = ?').get(id)
    return row as unknown as FdeGuardrailEventRecord
  }

  listGuardrailEvents(projectId: string, limit = 40): FdeGuardrailEventRecord[] {
    const safeLimit = Math.max(1, Math.min(200, limit))
    return this.db
      .prepare('SELECT * FROM fde_guardrail_events WHERE project_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(projectId, safeLimit) as unknown as FdeGuardrailEventRecord[]
  }

  // ── fde_pass_k_runs (Phase 4 Batch 2 Pass^k stability gate) ───────────────

  recordPassKRun(input: {
    projectId: string
    batchId: string
    k: number
    totalCases: number
    passAtKPct: number
    passPowKPct: number
    thresholdPct: number
    meetsThreshold: boolean
    unstableCases: unknown[]
    summary: Record<string, unknown>
  }): FdePassKRunRecord {
    const now = new Date().toISOString()
    const id = `pk_${randomUUID().replace(/-/g, '').slice(0, 12)}`
    this.db
      .prepare(
        `INSERT INTO fde_pass_k_runs
         (id, project_id, batch_id, k, total_cases, pass_at_k_pct, pass_pow_k_pct, threshold_pct, meets_threshold, unstable_cases_json, summary_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.batchId,
        input.k,
        input.totalCases,
        input.passAtKPct,
        input.passPowKPct,
        input.thresholdPct,
        input.meetsThreshold ? 1 : 0,
        JSON.stringify(input.unstableCases),
        JSON.stringify(input.summary),
        now,
      )
    const row = this.db.prepare('SELECT * FROM fde_pass_k_runs WHERE id = ?').get(id)
    return row as unknown as FdePassKRunRecord
  }

  listPassKRuns(projectId: string, limit = 20): FdePassKRunRecord[] {
    const safeLimit = Math.max(1, Math.min(100, limit))
    return this.db
      .prepare('SELECT * FROM fde_pass_k_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(projectId, safeLimit) as unknown as FdePassKRunRecord[]
  }
}
