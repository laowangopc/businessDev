import { z } from 'zod'

export type WorkbenchMode = 'fde' | 'secretary' | 'dual'

export function resolveWorkbenchMode(env: NodeJS.ProcessEnv = process.env): WorkbenchMode {
  const raw = (env.DSH_WORKBENCH_MODE ?? 'dual').trim().toLowerCase()
  if (raw === 'fde' || raw === 'secretary' || raw === 'dual') return raw
  return 'dual'
}

export const LlmRoleSchema = z.enum(['reasoning', 'fast_tool', 'embedding'])
export type LlmRole = z.infer<typeof LlmRoleSchema>

export const LlmProviderSchema = z.enum(['deepseek', 'openai_compat'])
export type LlmProvider = z.infer<typeof LlmProviderSchema>

export const LlmCapabilitiesSchema = z.object({
  reachable: z.boolean(),
  ttftMs: z.number().nonnegative().optional(),
  totalMs: z.number().nonnegative().optional(),
  supportsTools: z.boolean(),
  reasoningFormat: z.enum(['reasoning_content', 'think_tag', 'none']),
  jsonMode: z.boolean(),
  maxContext: z.number().int().positive().optional(),
  compactionThreshold: z.number().min(0.1).max(1).optional(),
  error: z.string().optional(),
})
export type LlmCapabilities = z.infer<typeof LlmCapabilitiesSchema>

export const AdapterTypeSchema = z.enum(['bomp65', 'openapi_generic', 'dify', 'offline_bundle'])
export type AdapterType = z.infer<typeof AdapterTypeSchema>

export const GateLevelSchema = z.enum(['L0', 'L1', 'L2', 'L3', 'L4_SYNC'])
export type GateLevel = z.infer<typeof GateLevelSchema>

export const StagingDiffStatusSchema = z.enum(['pending', 'extracted', 'promoted', 'dismissed'])
export type StagingDiffStatus = z.infer<typeof StagingDiffStatusSchema>

export interface FdeProjectRecord {
  id: string
  slug: string
  name: string
  workspace_path: string
  active_branch: string
  workbench_eval_project_id: string | null
  created_at: string
  updated_at: string
}

export interface FdeLlmProfileRecord {
  id: string
  name: string
  role: LlmRole
  provider: LlmProvider
  base_url: string
  model_name: string
  credential_ref: string
  capabilities_json: string | null
  last_probed_at: string | null
  updated_at: string
}

export interface FdeLlmProfileView extends Omit<FdeLlmProfileRecord, 'capabilities_json'> {
  capabilities: LlmCapabilities | null
  masked_api_key: string
}

export interface FdePlatformConnectionRecord {
  id: string
  project_id: string
  adapter_type: AdapterType
  base_url: string | null
  api_spec_path: string | null
  mapping_config_json: string | null
  credential_ref: string | null
  protected_domains_json: string
  created_at: string
  updated_at: string
}

export interface FdeGateRunRecord {
  id: string
  project_id: string
  branch_name: string
  commit_sha: string | null
  gate_level: GateLevel
  passed: number
  summary_json: string
  report_path: string
  created_at: string
}

export interface FdeStagingDiffRecord {
  id: string
  project_id: string
  agent_slug: string
  skill_slug: string | null
  original_draft_json: string
  human_edited_json: string
  diff_summary: string
  extracted_rule_id: string | null
  promoted_case_id: string | null
  status: StagingDiffStatus
  created_at: string
}

export const CreateProjectInputSchema = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9-_]{1,63}$/, 'slug 仅允许小写字母、数字、短横线与下划线'),
  name: z.string().min(1).max(120),
  workspaceRoot: z.string().min(1).optional(),
  workbenchEvalProjectId: z.string().min(1).optional(),
})
export type CreateProjectInput = z.infer<typeof CreateProjectInputSchema>

export const CreateLlmProfileInputSchema = z.object({
  name: z.string().min(1).max(120),
  role: LlmRoleSchema,
  provider: LlmProviderSchema.default('openai_compat'),
  baseUrl: z.string().url(),
  modelName: z.string().min(1),
  apiKey: z.string().default(''),
})
export type CreateLlmProfileInput = z.infer<typeof CreateLlmProfileInputSchema>
