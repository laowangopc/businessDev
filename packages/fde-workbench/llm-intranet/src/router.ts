import type { FdeLlmProfileRecord, LlmCapabilities } from '@deepseek-ai/dsh-fde-workbench-core'

export type FdeTaskKind =
  | 'interview_spec'
  | 'tacit_rule_extraction'
  | 'ontology_draft'
  | 'tool_execution'
  | 'field_mapping'
  | 'skill_authoring'
  | 'l3_eval_chat'
  | 'diff_attribution'

export interface RouteDecision {
  profile: FdeLlmProfileRecord
  capabilities: LlmCapabilities | null
  slot: 'reasoning' | 'fast_tool'
  reason: string
  compactionThreshold: number
}

const REASONING_TASKS = new Set<FdeTaskKind>([
  'interview_spec',
  'tacit_rule_extraction',
  'ontology_draft',
])

const TOOL_REQUIRED_TASKS = new Set<FdeTaskKind>([
  'tool_execution',
  'field_mapping',
  'skill_authoring',
  'l3_eval_chat',
])

function parseCapabilities(record: FdeLlmProfileRecord): LlmCapabilities | null {
  if (!record.capabilities_json) return null
  try {
    return JSON.parse(record.capabilities_json) as LlmCapabilities
  } catch {
    return null
  }
}

/**
 * Dual-model router:
 * - Routes deep reasoning tasks to `reasoning` slot.
 * - Routes tool/fast tasks to `fast_tool` slot and NEVER selects a model with `supportsTools === false`
 *   (e.g. private DeepSeek-R1 without native tool_calls) when tools are required.
 */
export function selectIntranetLlmProfile(
  profiles: FdeLlmProfileRecord[],
  task: FdeTaskKind,
  options?: { requireTools?: boolean },
): RouteDecision | null {
  const candidates = profiles
    .filter((p) => p.role !== 'embedding')
    .map((profile) => ({ profile, capabilities: parseCapabilities(profile) }))
    .filter(({ capabilities }) => capabilities === null || capabilities.reachable !== false)

  if (candidates.length === 0) return null

  const requireTools = TOOL_REQUIRED_TASKS.has(task) || options?.requireTools === true
  const preferReasoning = REASONING_TASKS.has(task) && !requireTools

  // Strict tool-calling gate: only probed, reachable models verified to support tool_calls
  const toolCapable = candidates.filter(
    ({ capabilities }) => capabilities?.reachable === true && capabilities?.supportsTools === true,
  )

  if (requireTools) {
    const fastToolMatch = toolCapable.find((c) => c.profile.role === 'fast_tool')
    if (fastToolMatch) {
      return {
        profile: fastToolMatch.profile,
        capabilities: fastToolMatch.capabilities,
        slot: 'fast_tool',
        reason: `任务 ${task} 需要工具调用，已路由至 Fast/Tool 槽位 (${fastToolMatch.profile.model_name})`,
        compactionThreshold: fastToolMatch.capabilities?.compactionThreshold ?? 0.8,
      }
    }
    const anyToolMatch = toolCapable[0]
    if (anyToolMatch) {
      return {
        profile: anyToolMatch.profile,
        capabilities: anyToolMatch.capabilities,
        slot: 'fast_tool',
        reason: `任务 ${task} 需要工具调用，已降级路由至支持 tool_calls 的模型 (${anyToolMatch.profile.model_name})`,
        compactionThreshold: anyToolMatch.capabilities?.compactionThreshold ?? 0.8,
      }
    }
    return null
  }

  if (preferReasoning) {
    const reasoningMatch = candidates.find((c) => c.profile.role === 'reasoning')
    if (reasoningMatch) {
      return {
        profile: reasoningMatch.profile,
        capabilities: reasoningMatch.capabilities,
        slot: 'reasoning',
        reason: `任务 ${task} 偏向深度推理，已路由至 Reasoning 槽位 (${reasoningMatch.profile.model_name})`,
        compactionThreshold: reasoningMatch.capabilities?.compactionThreshold ?? 0.8,
      }
    }
  }

  const fallback = candidates.find((c) => c.profile.role === 'fast_tool') ?? candidates[0]!
  return {
    profile: fallback.profile,
    capabilities: fallback.capabilities,
    slot: fallback.profile.role === 'reasoning' ? 'reasoning' : 'fast_tool',
    reason: `默认路由至 ${fallback.profile.model_name}`,
    compactionThreshold: fallback.capabilities?.compactionThreshold ?? 0.8,
  }
}
