import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface ScriptDriftItem {
  scriptName: string
  canonicalPath: string | null
  canonicalSha256: string | null
  copies: Array<{
    skillSlug: string
    filePath: string
    sha256: string
    drifted: boolean
  }>
}

export interface ScriptGovernanceReport {
  skillsRoot: string
  sharedDir: string
  totalSharedScripts: number
  driftCount: number
  items: ScriptDriftItem[]
}

function sha256File(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

export function detectScriptDrift(workspacePath: string): ScriptGovernanceReport {
  const skillsRoot = join(workspacePath, 'skills')
  const sharedDir = join(skillsRoot, '_shared')
  const canonicalMap = new Map<string, { path: string; sha256: string }>()

  if (existsSync(sharedDir)) {
    for (const ent of readdirSync(sharedDir, { withFileTypes: true })) {
      if (ent.isFile() && ent.name.endsWith('.py')) {
        const p = join(sharedDir, ent.name)
        canonicalMap.set(ent.name, { path: p, sha256: sha256File(p) })
      }
    }
  }

  const byScriptName = new Map<string, Array<{ skillSlug: string; filePath: string; sha256: string }>>()

  if (existsSync(skillsRoot)) {
    for (const ent of readdirSync(skillsRoot, { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name === '_shared' || ent.name.startsWith('.')) continue
      const scriptsDir = join(skillsRoot, ent.name, 'scripts')
      if (!existsSync(scriptsDir)) continue
      for (const file of readdirSync(scriptsDir, { withFileTypes: true })) {
        if (!file.isFile() || !file.name.endsWith('.py')) continue
        const filePath = join(scriptsDir, file.name)
        const list = byScriptName.get(file.name) ?? []
        list.push({ skillSlug: ent.name, filePath, sha256: sha256File(filePath) })
        byScriptName.set(file.name, list)
      }
    }
  }

  const items: ScriptDriftItem[] = []
  let driftCount = 0

  for (const [scriptName, copies] of byScriptName.entries()) {
    const canonical = canonicalMap.get(scriptName)
    if (!canonical && copies.length < 2) continue
    const baselineHash = canonical?.sha256 ?? copies[0]!.sha256
    const annotated = copies.map((c) => {
      const drifted = c.sha256 !== baselineHash
      if (drifted) driftCount += 1
      return { ...c, drifted }
    })
    items.push({
      scriptName,
      canonicalPath: canonical?.path ?? null,
      canonicalSha256: canonical?.sha256 ?? null,
      copies: annotated,
    })
  }

  return {
    skillsRoot,
    sharedDir,
    totalSharedScripts: canonicalMap.size,
    driftCount,
    items,
  }
}

/**
 * Converge drifted skill copies from skills/_shared/<scriptName>.
 */
export function convergeSharedScripts(workspacePath: string): {
  syncedFiles: string[]
  report: ScriptGovernanceReport
} {
  const initial = detectScriptDrift(workspacePath)
  const syncedFiles: string[] = []
  mkdirSync(initial.sharedDir, { recursive: true })

  for (const item of initial.items) {
    if (!item.canonicalPath) continue
    for (const copy of item.copies) {
      if (copy.drifted) {
        copyFileSync(item.canonicalPath, copy.filePath)
        syncedFiles.push(copy.filePath)
      }
    }
  }

  return {
    syncedFiles,
    report: detectScriptDrift(workspacePath),
  }
}
