import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

export interface GitBranchInfo {
  name: string
  current: boolean
  commitSha: string
}

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

export function ensureGitRepo(workspacePath: string): { initialized: boolean; currentBranch: string } {
  const gitDir = join(workspacePath, '.git')
  if (!existsSync(gitDir)) {
    runGit(workspacePath, ['init', '-b', 'main'])
    runGit(workspacePath, ['config', 'user.name', 'FDE Workbench'])
    runGit(workspacePath, ['config', 'user.email', 'fde-workbench@local'])
    runGit(workspacePath, ['add', '.'])
    runGit(workspacePath, ['commit', '-m', 'chore: initialize FDE project workspace'])
    return { initialized: true, currentBranch: 'main' }
  }
  const currentBranch = runGit(workspacePath, ['rev-parse', '--abbrev-ref', 'HEAD'])
  return { initialized: false, currentBranch }
}

export function listGitBranches(workspacePath: string): GitBranchInfo[] {
  ensureGitRepo(workspacePath)
  const raw = runGit(workspacePath, ['branch', '--format=%(HEAD)|%(refname:short)|%(objectname:short)'])
  if (!raw) return []
  return raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [head, name, commitSha] = line.split('|')
      return {
        name: name ?? '',
        current: head === '*',
        commitSha: commitSha ?? '',
      }
    })
}

function assertValidBranchName(branchName: string): void {
  if (
    !branchName ||
    branchName.startsWith('-') ||
    !/^[a-zA-Z0-9._/-]{1,80}$/.test(branchName) ||
    branchName.includes('..')
  ) {
    throw new Error(`非法分支名: ${branchName}`)
  }
}

export function createGitBranch(workspacePath: string, branchName: string, baseBranch?: string): GitBranchInfo {
  ensureGitRepo(workspacePath)
  assertValidBranchName(branchName)
  if (baseBranch) assertValidBranchName(baseBranch)
  const args = baseBranch ? ['checkout', '-b', branchName, baseBranch] : ['checkout', '-b', branchName]
  runGit(workspacePath, args)
  const commitSha = runGit(workspacePath, ['rev-parse', '--short', 'HEAD'])
  return { name: branchName, current: true, commitSha }
}

export function checkoutGitBranch(workspacePath: string, branchName: string): GitBranchInfo {
  ensureGitRepo(workspacePath)
  assertValidBranchName(branchName)
  runGit(workspacePath, ['checkout', branchName])
  const commitSha = runGit(workspacePath, ['rev-parse', '--short', 'HEAD'])
  return { name: branchName, current: true, commitSha }
}

export function mergeGitBranch(
  workspacePath: string,
  sourceBranch: string,
  targetBranch = 'main',
): { merged: boolean; targetBranch: string; commitSha: string } {
  ensureGitRepo(workspacePath)
  assertValidBranchName(sourceBranch)
  assertValidBranchName(targetBranch)
  runGit(workspacePath, ['checkout', targetBranch])
  runGit(workspacePath, ['merge', '--no-ff', sourceBranch, '-m', `merge: ${sourceBranch} into ${targetBranch}`])
  const commitSha = runGit(workspacePath, ['rev-parse', '--short', 'HEAD'])
  return { merged: true, targetBranch, commitSha }
}

export function commitWorkspaceChanges(
  workspacePath: string,
  message: string,
): { committed: boolean; commitSha: string; branch: string } {
  ensureGitRepo(workspacePath)
  const status = runGit(workspacePath, ['status', '--porcelain'])
  const branch = runGit(workspacePath, ['rev-parse', '--abbrev-ref', 'HEAD'])
  if (!status) {
    const commitSha = runGit(workspacePath, ['rev-parse', '--short', 'HEAD'])
    return { committed: false, commitSha, branch }
  }
  runGit(workspacePath, ['add', '.'])
  runGit(workspacePath, ['commit', '-m', message])
  const commitSha = runGit(workspacePath, ['rev-parse', '--short', 'HEAD'])
  return { committed: true, commitSha, branch }
}

