import { lstatSync, realpathSync } from 'node:fs'
import * as path from 'node:path'

/**
 * Resolve a relative path strictly inside `root`, rejecting absolute paths,
 * `..` traversal, Windows reserved device names, symlinks, and junctions.
 */
export function resolveSafeProjectPath(root: string, input: string, allowNewLeaf = false): string {
  const deny = (): never => {
    throw new Error(`不安全的项目路径: ${input}`)
  }
  if (!path.isAbsolute(root) || !input || path.isAbsolute(input) || path.win32.isAbsolute(input)) {
    deny()
  }

  const parts = input.split(/[\\/]/)
  for (const p of parts) {
    if (
      !p ||
      p === '.' ||
      p === '..' ||
      /[<>:"|?*\x00-\x1f]|[. ]$/.test(p) ||
      /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(p)
    ) {
      deny()
    }
  }

  if (!lstatSync(root).isDirectory()) deny()
  let current = realpathSync.native(root)
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]!)
    const last = i === parts.length - 1
    const st = lstatSync(current, { throwIfNoEntry: false })
    if (!st) {
      if (last && allowNewLeaf) return current
      return deny()
    }
    if (st.isSymbolicLink() || !(st.isDirectory() || (last && st.isFile()))) deny()
    if (realpathSync.native(current) !== current) deny()
  }
  return current
}
