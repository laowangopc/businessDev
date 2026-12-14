import type { FdeStagingDiffRecord } from '@deepseek-ai/dsh-fde-workbench-core'

export interface ExtractedTacitRuleDraft {
  ruleId: string
  sourceDiffId: string
  agentSlug: string
  skillSlug: string | null
  category: 'data_fetch' | 'tool_invocation' | 'business_judgment'
  summary: string
  yamlSnippet: string
}

export function extractTacitRuleFromDiff(diff: FdeStagingDiffRecord): ExtractedTacitRuleDraft {
  const lower = diff.diff_summary.toLowerCase()
  const category: ExtractedTacitRuleDraft['category'] =
    lower.includes('取数') || lower.includes('字段') || lower.includes('口径')
      ? 'data_fetch'
      : lower.includes('工具') || lower.includes('调用') || lower.includes('超时')
        ? 'tool_invocation'
        : 'business_judgment'

  const ruleId = `tacit_${diff.id.replace(/^diff_/, '')}`
  const yamlSnippet = [
    `- id: "${ruleId}"`,
    `  agent: "${diff.agent_slug}"`,
    ...(diff.skill_slug ? [`  skill: "${diff.skill_slug}"`] : []),
    `  category: "${category}"`,
    `  sourceDiffId: "${diff.id}"`,
    `  description: "${diff.diff_summary.replace(/"/g, '\\"')}"`,
    '  status: "draft_pending_signoff"',
  ].join('\n')

  return {
    ruleId,
    sourceDiffId: diff.id,
    agentSlug: diff.agent_slug,
    skillSlug: diff.skill_slug,
    category,
    summary: diff.diff_summary,
    yamlSnippet,
  }
}

export type AttributionCause = '取数不准' | '调用出错' | '判断偏差'

export interface DiffCluster {
  clusterKey: string
  agentSlug: string
  skillSlug: string | null
  cause: AttributionCause
  diffIds: string[]
  sampleSummaries: string[]
  proposedRuleId: string
  proposedCaseDraft: {
    caseId: string
    split: 'regression'
    draft: true
    question: string
    baseline: { steps: unknown[]; final: Record<string, unknown> }
  }
}

function mapCause(category: ExtractedTacitRuleDraft['category']): AttributionCause {
  if (category === 'data_fetch') return '取数不准'
  if (category === 'tool_invocation') return '调用出错'
  return '判断偏差'
}

/**
 * Cluster Staging human-edited diffs into 3 root causes (取数不准 / 调用出错 / 判断偏差)
 * and generate draft regression cases (always draft=true, never auto-promoted).
 */
export function clusterStagingDiffs(diffs: FdeStagingDiffRecord[]): DiffCluster[] {
  const groups = new Map<string, { cause: AttributionCause; agentSlug: string; skillSlug: string | null; items: FdeStagingDiffRecord[] }>()

  for (const d of diffs) {
    const draft = extractTacitRuleFromDiff(d)
    const cause = mapCause(draft.category)
    const key = `${d.agent_slug}::${d.skill_slug ?? '*'}::${cause}`
    const existing = groups.get(key)
    if (existing) {
      existing.items.push(d)
    } else {
      groups.set(key, { cause, agentSlug: d.agent_slug, skillSlug: d.skill_slug, items: [d] })
    }
  }

  const clusters: DiffCluster[] = []
  let idx = 1
  for (const [clusterKey, g] of groups.entries()) {
    const first = g.items[0]!
    clusters.push({
      clusterKey,
      agentSlug: g.agentSlug,
      skillSlug: g.skillSlug,
      cause: g.cause,
      diffIds: g.items.map((i) => i.id),
      sampleSummaries: g.items.slice(0, 5).map((i) => i.diff_summary),
      proposedRuleId: `tacit_cluster_${idx}`,
      proposedCaseDraft: {
        caseId: `reg-diff-${first.id.replace(/^diff_/, '')}`,
        split: 'regression',
        draft: true,
        question: `[待专家复核] 针对 ${g.agentSlug} (${g.cause}): ${first.diff_summary}`,
        baseline: { steps: [], final: {} },
      },
    })
    idx += 1
  }
  return clusters
}
