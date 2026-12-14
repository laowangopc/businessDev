import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface AgentBaselineCaseV1 {
  caseId: string
  split: 'regression' | 'holdout'
  skillId?: string
  question: string
  draft: boolean
  baseline: {
    steps: unknown[]
    final: Record<string, unknown>
  }
}

export interface AgentBaselinesBundleV1 {
  schemaVersion: 'agent-baselines/v1'
  exportedAt: string
  projectSlug: string
  cases: AgentBaselineCaseV1[]
}

/**
 * Export workspace evals/golden-dataset.json to agent-baselines/v1.
 * Enforces draft=true by default so probe outputs are never forged as ground truth.
 */
export function buildAgentBaselinesV1(workspacePath: string, projectSlug: string): AgentBaselinesBundleV1 {
  const goldenPath = join(workspacePath, 'evals', 'golden-dataset.json')
  const cases: AgentBaselineCaseV1[] = []

  if (existsSync(goldenPath)) {
    const raw = JSON.parse(readFileSync(goldenPath, 'utf8')) as {
      cases?: Array<{
        id?: string
        caseId?: string
        split?: 'regression' | 'holdout'
        skillId?: string
        question?: string
        baseline?: { steps?: unknown[]; final?: Record<string, unknown> }
      }>
    }
    for (let i = 0; i < (raw.cases?.length ?? 0); i++) {
      const item = raw.cases![i]!
      if (!item.question) continue
      cases.push({
        caseId: item.caseId ?? item.id ?? `case-${i + 1}`,
        split: item.split === 'holdout' ? 'holdout' : 'regression',
        ...(item.skillId ? { skillId: item.skillId } : {}),
        question: item.question,
        draft: true,
        baseline: {
          steps: item.baseline?.steps ?? [],
          final: item.baseline?.final ?? {},
        },
      })
    }
  }

  return {
    schemaVersion: 'agent-baselines/v1',
    exportedAt: new Date().toISOString(),
    projectSlug,
    cases,
  }
}
