import { execFileSync } from 'node:child_process'
import type { FdeWorkbenchStore } from '../store/sqlite.ts'
import type { GateLevel } from '../types.ts'
import { ensureGitRepo, mergeGitBranch } from './branch.ts'

export type GateStatus = 'pass' | 'fail' | 'missing'

export type BranchGateSummary = Record<GateLevel, GateStatus>

const REQUIRED_MERGE_GATES: readonly GateLevel[] = ['L0', 'L1', 'L2', 'L3', 'L4_SYNC']

export function inspectBranchGates(
  store: FdeWorkbenchStore,
  projectId: string,
  branchName: string,
): { allPassed: boolean; gates: BranchGateSummary; missingOrFailed: GateLevel[] } {
  const runs = store.listGateRuns(projectId).filter((r) => r.branch_name === branchName)
  const gates: BranchGateSummary = {
    L0: 'missing',
    L1: 'missing',
    L2: 'missing',
    L3: 'missing',
    L4_SYNC: 'missing',
  }

  for (const level of REQUIRED_MERGE_GATES) {
    const latest = runs.find((r) => r.gate_level === level)
    if (!latest) {
      gates[level] = 'missing'
    } else {
      gates[level] = latest.passed === 1 ? 'pass' : 'fail'
    }
  }

  const missingOrFailed = REQUIRED_MERGE_GATES.filter((lvl) => gates[lvl] !== 'pass')
  return {
    allPassed: missingOrFailed.length === 0,
    gates,
    missingOrFailed,
  }
}

export function getHeadCommitSha(workspacePath: string): string {
  ensureGitRepo(workspacePath)
  return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
    cwd: workspacePath,
    encoding: 'utf8',
    windowsHide: true,
  }).trim()
}

export function gatedMergeBranch(
  store: FdeWorkbenchStore,
  project: { id: string; workspace_path: string },
  sourceBranch: string,
  targetBranch = 'main',
  options?: { enforceGates?: boolean },
): {
  merged: boolean
  targetBranch: string
  previousSnapshotSha: string
  commitSha: string
  gates: BranchGateSummary
} {
  const check = inspectBranchGates(store, project.id, sourceBranch)
  if (options?.enforceGates !== false && !check.allPassed) {
    throw new Error(
      `合并门禁未通过（分支 ${sourceBranch}）：缺少或未通过 ${check.missingOrFailed.join(', ')}`,
    )
  }

  const previousSnapshotSha = getHeadCommitSha(project.workspace_path)
  const merged = mergeGitBranch(project.workspace_path, sourceBranch, targetBranch)
  store.updateProjectBranch(project.id, targetBranch)
  return {
    ...merged,
    previousSnapshotSha,
    gates: check.gates,
  }
}

/**
 * Safe rollback: creates a new revert/snapshot commit instead of destructive git reset --hard.
 */
export function rollbackBranchToSnapshot(
  workspacePath: string,
  snapshotSha: string,
  targetBranch = 'main',
): { rolledBack: boolean; targetBranch: string; commitSha: string; restoredFrom: string } {
  if (!/^[0-9a-fA-F]{6,40}$/.test(snapshotSha)) {
    throw new Error(`非法的快照 Commit SHA: ${snapshotSha}`)
  }
  ensureGitRepo(workspacePath)
  execFileSync('git', ['checkout', targetBranch], { cwd: workspacePath, windowsHide: true })
  execFileSync('git', ['checkout', snapshotSha, '--', '.'], { cwd: workspacePath, windowsHide: true })
  execFileSync(
    'git',
    ['commit', '--allow-empty', '-m', `revert: rollback ${targetBranch} to snapshot ${snapshotSha}`],
    { cwd: workspacePath, windowsHide: true },
  )
  const commitSha = getHeadCommitSha(workspacePath)
  return { rolledBack: true, targetBranch, commitSha, restoredFrom: snapshotSha }
}
