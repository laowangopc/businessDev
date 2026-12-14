import type { RiskAlert, ScheduleEntry } from '../../packages/client/ui-smart-secretary/src/client/demo-data.ts'
import type { LocaleCode } from './i18n.ts'

export interface ReportFdeProject {
  name: string
  slug: string
  active_branch: string
}

export interface ReportTaskRecord {
  prompt: string
  reply: string
}

export interface BusinessAnalysisReportData {
  generatedAt: Date
  locale: LocaleCode
  activeExpert?: {
    name: string
    category: string
    department: string
    summary: string
  } | undefined
  schedule: readonly ScheduleEntry[]
  riskAlerts: readonly RiskAlert[]
  nplStats: {
    total: number
    exempt: number
    liable: number
    manual: number
  }
  weeklyTasks: readonly number[]
  categoryShare: readonly (readonly [string, number])[]
  sessionCount: number
  favoriteNames: readonly string[]
  recentNames: readonly string[]
  taskReplies: readonly ReportTaskRecord[]
  fdeProjects: readonly ReportFdeProject[]
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function formatReportTimestamp(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function buildReportFilename(date: Date, ext: 'md' | 'pdf', locale: LocaleCode): string {
  const stamp = `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}_${pad2(date.getHours())}${pad2(date.getMinutes())}`
  const prefix = locale === 'zh' ? '业务分析报告' : 'business-analysis-report'
  return `${prefix}_${stamp}.${ext}`
}

const LEVEL_LABEL_ZH: Record<RiskAlert['level'], string> = {
  high: '高风险',
  medium: '中风险',
  low: '低风险',
}

const LEVEL_LABEL_EN: Record<RiskAlert['level'], string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

function escapeMdCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}

/**
 * Build a structured Markdown business analysis report capturing the current
 * workbench schedule, risk alerts, NPL & platform metrics, FDE projects, and
 * active task analysis records.
 */
export function buildBusinessReportMarkdown(data: BusinessAnalysisReportData): string {
  const isZh = data.locale === 'zh'
  const ts = formatReportTimestamp(data.generatedAt)
  const weeklyTotal = data.weeklyTasks.reduce((sum, n) => sum + n, 0)
  const weeklyPeak = data.weeklyTasks.length > 0 ? Math.max(...data.weeklyTasks) : 0
  const highRiskCount = data.riskAlerts.filter((item) => item.level === 'high').length
  const pendingScheduleCount = data.schedule.filter((item) => !item.arranged).length

  const lines: string[] = []

  if (isZh) {
    lines.push('# 随身秘书 · 当前业务分析报告')
    lines.push('')
    lines.push(`> 生成时间：${ts}  `)
    lines.push(
      `> 当前协同数字员工：${data.activeExpert ? `${data.activeExpert.name}（${data.activeExpert.department}）` : '随身秘书综合工作台'}  `,
    )
    lines.push(
      `> 摘要概览：今日待推进日程 ${pendingScheduleCount} 项、高风险预警 ${highRiskCount} 项、近 7 日累计任务 ${weeklyTotal} 次、已分析记录 ${data.taskReplies.length} 条。`,
    )
    lines.push('')

    lines.push('## 一、今日工作日程概览')
    lines.push('')
    lines.push('| 事项名称 | 时间与地点 | 当前状态 |')
    lines.push('| --- | --- | --- |')
    for (const item of data.schedule) {
      lines.push(
        `| ${escapeMdCell(item.title)} | ${escapeMdCell(item.detail)} | ${item.arranged ? '已安排' : '未开始'} |`,
      )
    }
    lines.push('')

    lines.push('## 二、重点风险预警清单')
    lines.push('')
    lines.push('| 风险等级 | 预警主题 | 涉及客户与详情 | 触发时间 |')
    lines.push('| --- | --- | --- | --- |')
    for (const alert of data.riskAlerts) {
      lines.push(
        `| ${LEVEL_LABEL_ZH[alert.level]} | ${escapeMdCell(alert.title)} | ${escapeMdCell(alert.subject)} | ${escapeMdCell(alert.raisedAt)} |`,
      )
    }
    lines.push('')

    lines.push('## 三、业务运行与不良资产认定指标')
    lines.push('')
    lines.push(`- **工作区已创建任务**：${data.sessionCount} 个会话`)
    lines.push(`- **近 7 天累计处理量**：${weeklyTotal} 次（单日峰值 ${weeklyPeak} 次）`)
    lines.push(
      `- **不良资产责任认定概况**：总认定 ${data.nplStats.total} 项（尽职免责 ${data.nplStats.exempt} / 失职追责 ${data.nplStats.liable} / 转人工复核 ${data.nplStats.manual}）`,
    )
    lines.push(
      `- **收藏数字员工**：${data.favoriteNames.length > 0 ? data.favoriteNames.join('、') : '暂无'}`,
    )
    lines.push(
      `- **最近使用数字员工**：${data.recentNames.length > 0 ? data.recentNames.join('、') : '暂无'}`,
    )
    lines.push('')
    lines.push('### 业务分类使用占比')
    lines.push('')
    lines.push('| 业务分类 | 占比 |')
    lines.push('| --- | --- |')
    for (const [name, share] of data.categoryShare) {
      lines.push(`| ${escapeMdCell(name)} | ${share}% |`)
    }
    lines.push('')

    if (data.fdeProjects.length > 0) {
      lines.push('## 四、关联 FDE 工程项目快照')
      lines.push('')
      lines.push('| 项目名称 | 项目标识 | 当前 Git 分支 |')
      lines.push('| --- | --- | --- |')
      for (const proj of data.fdeProjects) {
        lines.push(
          `| ${escapeMdCell(proj.name)} | \`${escapeMdCell(proj.slug)}\` | \`${escapeMdCell(proj.active_branch)}\` |`,
        )
      }
      lines.push('')
    }

    lines.push(data.fdeProjects.length > 0 ? '## 五、当前工作台业务分析记录' : '## 四、当前工作台业务分析记录')
    lines.push('')
    if (data.taskReplies.length === 0) {
      lines.push('当前会话尚未提交新的任务分析指令；以上内容基于工作台实时日程、风险预警与运行指标自动汇总。')
    } else {
      data.taskReplies.forEach((record, index) => {
        lines.push(`### 记录 ${index + 1}：${record.prompt}`)
        lines.push('')
        lines.push(record.reply)
        lines.push('')
      })
    }
  } else {
    lines.push('# Smart Secretary · Current Business Analysis Report')
    lines.push('')
    lines.push(`> Generated at: ${ts}  `)
    lines.push(
      `> Active digital employee: ${data.activeExpert ? `${data.activeExpert.name} (${data.activeExpert.department})` : 'Smart Secretary Workbench'}  `,
    )
    lines.push(
      `> Executive summary: ${pendingScheduleCount} pending agenda item(s), ${highRiskCount} high-severity alert(s), ${weeklyTotal} tasks in the last 7 days, ${data.taskReplies.length} workbench analysis entry(ies).`,
    )
    lines.push('')

    lines.push('## 1. Today Schedule Overview')
    lines.push('')
    lines.push('| Item | Time & Location | Status |')
    lines.push('| --- | --- | --- |')
    for (const item of data.schedule) {
      lines.push(
        `| ${escapeMdCell(item.title)} | ${escapeMdCell(item.detail)} | ${item.arranged ? 'Arranged' : 'Not started'} |`,
      )
    }
    lines.push('')

    lines.push('## 2. Active Risk Alerts')
    lines.push('')
    lines.push('| Severity | Alert | Subject & Details | Raised At |')
    lines.push('| --- | --- | --- | --- |')
    for (const alert of data.riskAlerts) {
      lines.push(
        `| ${LEVEL_LABEL_EN[alert.level]} | ${escapeMdCell(alert.title)} | ${escapeMdCell(alert.subject)} | ${escapeMdCell(alert.raisedAt)} |`,
      )
    }
    lines.push('')

    lines.push('## 3. Operations & NPL Determination Metrics')
    lines.push('')
    lines.push(`- **Workspace sessions**: ${data.sessionCount}`)
    lines.push(`- **7-day task volume**: ${weeklyTotal} (daily peak: ${weeklyPeak})`)
    lines.push(
      `- **NPL accountability pool**: ${data.nplStats.total} total (${data.nplStats.exempt} exempted / ${data.nplStats.liable} held liable / ${data.nplStats.manual} manual review)`,
    )
    lines.push(
      `- **Saved employees**: ${data.favoriteNames.length > 0 ? data.favoriteNames.join(', ') : 'None'}`,
    )
    lines.push(
      `- **Recently used employees**: ${data.recentNames.length > 0 ? data.recentNames.join(', ') : 'None'}`,
    )
    lines.push('')
    lines.push('### Category Usage Share')
    lines.push('')
    lines.push('| Category | Share |')
    lines.push('| --- | --- |')
    for (const [name, share] of data.categoryShare) {
      lines.push(`| ${escapeMdCell(name)} | ${share}% |`)
    }
    lines.push('')

    if (data.fdeProjects.length > 0) {
      lines.push('## 4. Linked FDE Studio Projects')
      lines.push('')
      lines.push('| Project | Slug | Active Branch |')
      lines.push('| --- | --- | --- |')
      for (const proj of data.fdeProjects) {
        lines.push(
          `| ${escapeMdCell(proj.name)} | \`${escapeMdCell(proj.slug)}\` | \`${escapeMdCell(proj.active_branch)}\` |`,
        )
      }
      lines.push('')
    }

    lines.push(data.fdeProjects.length > 0 ? '## 5. Workbench Analysis Notes' : '## 4. Workbench Analysis Notes')
    lines.push('')
    if (data.taskReplies.length === 0) {
      lines.push('No ad-hoc workbench prompt has been submitted yet; report compiled from live schedule, risk alerts, and operational metrics.')
    } else {
      data.taskReplies.forEach((record, index) => {
        lines.push(`### Entry ${index + 1}: ${record.prompt}`)
        lines.push('')
        lines.push(record.reply)
        lines.push('')
      })
    }
  }

  return `${lines.join('\n').trimEnd()}\n`
}

export interface PdfJpegPageInput {
  bytes: Uint8Array
  widthPx: number
  heightPx: number
}

const ASCII_ENCODER = new TextEncoder()

function ascii(text: string): Uint8Array {
  return ASCII_ENCODER.encode(text)
}

function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  let total = 0
  for (const chunk of chunks) total += chunk.byteLength
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

/**
 * Assemble a standards-compliant PDF 1.4 multi-page document embedding JPEG
 * page images scaled cleanly to A4 (595.28 x 841.89 pt). Zero external fonts or
 * CDN dependencies, ensuring crisp CJK/Chinese rendering in any PDF viewer.
 */
export function buildPdfFromJpegPages(pages: readonly PdfJpegPageInput[]): Uint8Array {
  if (pages.length === 0) {
    throw new Error('Cannot build PDF with zero pages')
  }

  const pageWidthPt = 595.28
  const pageHeightPt = 841.89

  // Object allocation:
  // 1: Catalog
  // 2: Pages
  // For each page i (0-based):
  //   imgObj     = 3 + i * 3
  //   contentObj = 4 + i * 3
  //   pageObj    = 5 + i * 3
  const objects: Array<{ id: number; body: Uint8Array }> = []
  const pageIds: number[] = []

  pages.forEach((page, i) => {
    const imgId = 3 + i * 3
    const contentId = 4 + i * 3
    const pageId = 5 + i * 3
    pageIds.push(pageId)

    const imgHeader = ascii(
      `<< /Type /XObject /Subtype /Image /Width ${page.widthPx} /Height ${page.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.bytes.byteLength} >>\nstream\n`,
    )
    const imgFooter = ascii('\nendstream')
    objects.push({
      id: imgId,
      body: concatBytes([imgHeader, page.bytes, imgFooter]),
    })

    const drawCmd = `q\n${pageWidthPt.toFixed(2)} 0 0 ${pageHeightPt.toFixed(2)} 0 0 cm\n/Im${i} Do\nQ\n`
    const drawBytes = ascii(drawCmd)
    objects.push({
      id: contentId,
      body: concatBytes([
        ascii(`<< /Length ${drawBytes.byteLength} >>\nstream\n`),
        drawBytes,
        ascii('endstream'),
      ]),
    })

    objects.push({
      id: pageId,
      body: ascii(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt.toFixed(2)} ${pageHeightPt.toFixed(2)}] /Resources << /XObject << /Im${i} ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`,
      ),
    })
  })

  const allObjects: Array<{ id: number; body: Uint8Array }> = [
    { id: 1, body: ascii('<< /Type /Catalog /Pages 2 0 R >>') },
    {
      id: 2,
      body: ascii(
        `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
      ),
    },
    ...objects,
  ]

  const chunks: Uint8Array[] = [ascii('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')]
  const offsets: number[] = [0]
  let currentOffset = chunks[0]!.byteLength

  for (const obj of allObjects) {
    offsets[obj.id] = currentOffset
    const prefix = ascii(`${obj.id} 0 obj\n`)
    const suffix = ascii('\nendobj\n')
    chunks.push(prefix, obj.body, suffix)
    currentOffset += prefix.byteLength + obj.body.byteLength + suffix.byteLength
  }

  const xrefOffset = currentOffset
  const totalObjects = allObjects.length + 1
  const xrefLines = [`xref`, `0 ${totalObjects}`, `0000000000 65535 f `]
  for (let id = 1; id < totalObjects; id += 1) {
    const off = offsets[id] ?? 0
    xrefLines.push(`${String(off).padStart(10, '0')} 00000 n `)
  }
  xrefLines.push(
    `trailer`,
    `<< /Size ${totalObjects} /Root 1 0 R >>`,
    `startxref`,
    `${xrefOffset}`,
    `%%EOF\n`,
  )
  chunks.push(ascii(xrefLines.join('\n')))

  return concatBytes(chunks)
}
