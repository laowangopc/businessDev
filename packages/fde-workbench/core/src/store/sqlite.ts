import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type {
  AdapterType,
  FdeGateRunRecord,
  FdeLlmProfileRecord,
  FdePlatformConnectionRecord,
  FdeProjectRecord,
  FdeStagingDiffRecord,
  GateLevel,
  LlmCapabilities,
  LlmProvider,
  LlmRole,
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
  }): FdeProjectRecord {
    const now = new Date().toISOString()
    const id = `proj_${randomUUID().replace(/-/g, '').slice(0, 12)}`
    const activeBranch = input.activeBranch ?? 'main'
    const evalProjectId = input.workbenchEvalProjectId ?? null
    this.db
      .prepare(
        `INSERT INTO fde_projects (id, slug, name, workspace_path, active_branch, workbench_eval_project_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, input.slug, input.name, input.workspacePath, activeBranch, evalProjectId, now, now)
    return this.getProject(id)!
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

  // ── fde_gate_runs ─────────────────────────────────────────────────────────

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
    reportPath: string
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
        input.reportPath,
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
}
