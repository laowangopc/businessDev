import type { FdeUserRole } from '../studio/rbac-client.ts'

export type ProjectLifecycleStatus = 'draft' | 'building' | 'staging' | 'released' | 'archived'
export type ProjectRiskLevel = 'low' | 'medium' | 'high' | 'critical'

export interface ProjectRecord {
  id: string
  slug: string
  name: string
  domainLabel?: string
  active_branch: string
  workspace_path?: string
  workbench_eval_project_id?: string | null
  status?: ProjectLifecycleStatus
  risk_level?: ProjectRiskLevel
  remarks?: string | null
  gates?: Record<'L0' | 'L1' | 'L2' | 'L3' | 'L4_SYNC', 'pass' | 'fail' | 'missing'>
  created_at?: string
  updated_at: string
}

export interface LlmProfileRecord {
  id: string
  name: string
  role: 'reasoning' | 'fast_tool' | 'embedding'
  provider?: string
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
    compactionThreshold?: number
  } | null
}

export interface AdapterRecord {
  id: string
  project_id: string
  adapter_type: 'bomp65' | 'dify' | 'openapi_generic' | 'offline_bundle'
  base_url: string | null
  protected_domains: string[]
  masked_credential: string
  mapping_config?: Record<string, unknown> | null
  updated_at?: string
}

export interface GateRunRecord {
  id: string
  project_id: string
  branch_name: string
  gate_level: 'L0' | 'L1' | 'L2' | 'L3' | 'L4_SYNC'
  passed: number
  summary_json: string
  report_path: string
  created_at: string
}

export interface ActivityFeedItem {
  id: string
  kind: 'gate'
  projectId: string
  projectName: string
  projectSlug: string
  branch: string
  level: string
  gateLevel?: string
  toolName?: string
  passed: boolean
  createdAt: string
}

export interface StagingDiffRecord {
  id: string
  project_id: string
  agent_slug: string
  skill_slug: string | null
  original_draft_json: string
  human_edited_json: string
  diff_summary: string
  extracted_rule_id: string | null
  status: 'pending' | 'extracted' | 'promoted' | 'ignored'
  created_at: string
}

export interface LlmRouteDecisionPayload {
  slot: 'reasoning' | 'fast_tool'
  reason: string
  compactionThreshold: number
  profile: LlmProfileRecord
}

export interface WorkbenchSummaryPayload {
  projectId: string
  workbenchEvalProjectId: string | null
  workbenchHealth: { ok: boolean; status: number; error?: string }
  gateRuns: GateRunRecord[]
}

let activeClientRole: FdeUserRole = 'fde_engineer'

export function setActiveApiRole(role: FdeUserRole): void {
  activeClientRole = role
}

export function getActiveApiRole(): FdeUserRole {
  return activeClientRole
}

function extractApiError(data: unknown, status: number): string {
  if (data && typeof data === 'object' && 'error' in data) {
    const errVal = (data as { error?: unknown }).error
    if (typeof errVal === 'string' && errVal.trim()) return errVal
    if (errVal && typeof errVal === 'object' && 'message' in errVal) {
      const msg = (errVal as { message?: unknown }).message
      if (typeof msg === 'string' && msg.trim()) return msg
    }
  }
  return `HTTP ${status}`
}

export async function apiRequest<T = unknown>(
  path: string,
  options?: { method?: string; body?: unknown; idempotencyKey?: string },
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  try {
    const headers: Record<string, string> = {
      'x-fde-role': activeClientRole,
    }
    if (options?.idempotencyKey) {
      headers['idempotency-key'] = options.idempotencyKey
    }
    if (options?.body !== undefined) {
      headers['content-type'] = 'application/json'
    }
    const res = await fetch(`/api/fde${path}`, {
      method: options?.method ?? 'GET',
      headers,
      ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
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
      ...(res.ok ? {} : { error: extractApiError(data, res.status) }),
    }
  } catch (err) {
    return { ok: false, status: 0, data: null, error: err instanceof Error ? err.message : String(err) }
  }
}
