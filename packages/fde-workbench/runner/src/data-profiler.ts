import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface ColumnProfile {
  name: string
  nonNullCount: number
  nullRate: number
  distinctCount: number
  sampleValues: unknown[]
}

export interface TableProfile {
  tableName: string
  rowCount: number
  primaryKeyCandidate: string | null
  columns: ColumnProfile[]
}

export interface DataProfileSnapshot {
  generatedAt: string
  sourceName: string
  tables: TableProfile[]
}

/**
 * Profile sanitized sample rows (JSON records) into data-profile/data_profile.json & gap_analysis.md.
 */
export function profileSampleTables(
  workspacePath: string,
  input: { sourceName: string; tables: Record<string, Array<Record<string, unknown>>> },
): { snapshot: DataProfileSnapshot; profilePath: string; gapAnalysisPath: string } {
  const tables: TableProfile[] = []

  for (const [tableName, rows] of Object.entries(input.tables)) {
    const rowCount = rows.length
    const colNames = new Set<string>()
    for (const row of rows) {
      for (const k of Object.keys(row)) colNames.add(k)
    }

    const columns: ColumnProfile[] = []
    let primaryKeyCandidate: string | null = null

    for (const name of colNames) {
      let nonNullCount = 0
      const distinct = new Set<string>()
      const samples: unknown[] = []
      for (const row of rows) {
        const val = row[name]
        if (val !== null && val !== undefined && val !== '') {
          nonNullCount += 1
          distinct.add(String(val))
          if (samples.length < 5 && !samples.includes(val)) samples.push(val)
        }
      }
      const nullRate = rowCount === 0 ? 0 : Number(((rowCount - nonNullCount) / rowCount).toFixed(4))
      if (primaryKeyCandidate === null && rowCount > 0 && nonNullCount === rowCount && distinct.size === rowCount) {
        primaryKeyCandidate = name
      }
      columns.push({
        name,
        nonNullCount,
        nullRate,
        distinctCount: distinct.size,
        sampleValues: samples,
      })
    }

    tables.push({ tableName, rowCount, primaryKeyCandidate, columns })
  }

  const snapshot: DataProfileSnapshot = {
    generatedAt: new Date().toISOString(),
    sourceName: input.sourceName,
    tables,
  }

  const profileDir = join(workspacePath, 'data-profile')
  mkdirSync(profileDir, { recursive: true })
  const profilePath = join(profileDir, 'data_profile.json')
  writeFileSync(profilePath, JSON.stringify(snapshot, null, 2) + '\n', 'utf8')

  const gapLines: string[] = [
    `# 数据探查与缺口分析 (${input.sourceName})`,
    '',
    `生成时间：${snapshot.generatedAt}`,
    '',
  ]
  for (const t of tables) {
    gapLines.push(`## 表：\`${t.tableName}\`（样本数：${t.rowCount}，候选主键：\`${t.primaryKeyCandidate ?? '未识别'}\`）`)
    const highNull = t.columns.filter((c) => c.nullRate >= 0.3)
    if (highNull.length === 0) {
      gapLines.push('- 空值率正常（无 >= 30% 缺失列）')
    } else {
      for (const c of highNull) {
        gapLines.push(`- **高缺失列**：\`${c.name}\` 空值率 ${(c.nullRate * 100).toFixed(1)}%（需在三值规则中按 UNKNOWN 兜底）`)
      }
    }
    gapLines.push('')
  }
  const gapAnalysisPath = join(profileDir, 'gap_analysis.md')
  writeFileSync(gapAnalysisPath, gapLines.join('\n'), 'utf8')

  return { snapshot, profilePath, gapAnalysisPath }
}
