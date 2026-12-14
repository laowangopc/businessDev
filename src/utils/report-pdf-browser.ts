import {
  buildPdfFromJpegPages,
  formatReportTimestamp,
  type BusinessAnalysisReportData,
  type PdfJpegPageInput,
} from './report-export.ts'

const PAGE_W = 1240
const PAGE_H = 1754
const MARGIN_X = 84
const CONTENT_W = PAGE_W - MARGIN_X * 2
const TOP_Y = 92
const FOOTER_Y = PAGE_H - 64
const MAX_BODY_Y = PAGE_H - 110

const FONT_STACK =
  "'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif"

interface PageCanvas {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
}

function createPageCanvas(): PageCanvas {
  const canvas = document.createElement('canvas')
  canvas.width = PAGE_W
  canvas.height = PAGE_H
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable')
  }
  // Clean white page background with subtle FinTech header accent bar
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)
  ctx.fillStyle = '#2563EB'
  ctx.fillRect(0, 0, PAGE_W, 10)
  return { canvas, ctx }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = text.split(/\r?\n/)
  const lines: string[] = []
  for (const para of paragraphs) {
    if (para === '') {
      lines.push('')
      continue
    }
    let current = ''
    for (const ch of para) {
      const candidate = current + ch
      if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
        lines.push(current)
        current = ch
      } else {
        current = candidate
      }
    }
    if (current) lines.push(current)
  }
  return lines
}

async function canvasToJpegBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) resolve(result)
        else reject(new Error('Failed to encode PDF page image'))
      },
      'image/jpeg',
      0.92,
    )
  })
  const buf = await blob.arrayBuffer()
  return new Uint8Array(buf)
}

/**
 * Render the current workbench business analysis report onto high-DPI A4 canvas
 * pages using native CJK typography and assemble a downloadable multi-page PDF.
 */
export async function renderReportToPdfBlob(data: BusinessAnalysisReportData): Promise<Blob> {
  const isZh = data.locale === 'zh'
  const pages: PageCanvas[] = [createPageCanvas()]
  let current = pages[0]!
  let y = TOP_Y

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > MAX_BODY_Y) {
      current = createPageCanvas()
      pages.push(current)
      y = TOP_Y
    }
  }

  const drawSectionHeading = (title: string) => {
    ensureSpace(56)
    const { ctx } = current
    ctx.fillStyle = '#2563EB'
    drawRoundedRect(ctx, MARGIN_X, y + 4, 6, 24, 3)
    ctx.fill()
    ctx.fillStyle = '#0F172A'
    ctx.font = `700 26px ${FONT_STACK}`
    ctx.fillText(title, MARGIN_X + 18, y + 26)
    y += 46
  }

  // Title banner
  {
    const { ctx } = current
    ctx.fillStyle = '#2563EB'
    ctx.font = `600 18px ${FONT_STACK}`
    ctx.fillText(isZh ? '随身秘书 · 智能业务工作台' : 'SMART SECRETARY · BUSINESS WORKBENCH', MARGIN_X, y)
    y += 38

    ctx.fillStyle = '#0F172A'
    ctx.font = `700 38px ${FONT_STACK}`
    ctx.fillText(isZh ? '当前业务分析报告' : 'Current Business Analysis Report', MARGIN_X, y)
    y += 34

    ctx.fillStyle = '#64748B'
    ctx.font = `400 19px ${FONT_STACK}`
    const meta = isZh
      ? `生成时间：${formatReportTimestamp(data.generatedAt)}   |   协同角色：${data.activeExpert ? data.activeExpert.name : '随身秘书综合工作台'}`
      : `Generated: ${formatReportTimestamp(data.generatedAt)}   |   Assistant: ${data.activeExpert ? data.activeExpert.name : 'Smart Secretary Workbench'}`
    ctx.fillText(meta, MARGIN_X, y)
    y += 28

    ctx.strokeStyle = '#DCE7F5'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(MARGIN_X, y)
    ctx.lineTo(MARGIN_X + CONTENT_W, y)
    ctx.stroke()
    y += 32
  }

  // Executive KPI cards row
  {
    ensureSpace(126)
    const { ctx } = current
    const weeklyTotal = data.weeklyTasks.reduce((sum, n) => sum + n, 0)
    const highRiskCount = data.riskAlerts.filter((item) => item.level === 'high').length
    const kpis = isZh
      ? [
          { label: '工作区会话', value: `${data.sessionCount}`, accent: '#2563EB' },
          { label: '近7天任务量', value: `${weeklyTotal}`, accent: '#0284C7' },
          { label: '高风险预警', value: `${highRiskCount}`, accent: '#DC2626' },
          { label: '不良认定总计', value: `${data.nplStats.total}`, accent: '#16A34A' },
        ]
      : [
          { label: 'Sessions', value: `${data.sessionCount}`, accent: '#2563EB' },
          { label: '7-Day Tasks', value: `${weeklyTotal}`, accent: '#0284C7' },
          { label: 'High Alerts', value: `${highRiskCount}`, accent: '#DC2626' },
          { label: 'NPL Cases', value: `${data.nplStats.total}`, accent: '#16A34A' },
        ]

    const gap = 20
    const cardW = (CONTENT_W - gap * 3) / 4
    kpis.forEach((kpi, idx) => {
      const x = MARGIN_X + idx * (cardW + gap)
      ctx.fillStyle = '#F8FAFE'
      drawRoundedRect(ctx, x, y, cardW, 102, 14)
      ctx.fill()
      ctx.strokeStyle = '#E2EBF5'
      ctx.lineWidth = 1.5
      ctx.stroke()

      ctx.fillStyle = kpi.accent
      drawRoundedRect(ctx, x, y + 18, 5, 66, 3)
      ctx.fill()

      ctx.fillStyle = '#64748B'
      ctx.font = `500 18px ${FONT_STACK}`
      ctx.fillText(kpi.label, x + 22, y + 40)

      ctx.fillStyle = '#0F172A'
      ctx.font = `700 34px ${FONT_STACK}`
      ctx.fillText(kpi.value, x + 22, y + 84)
    })
    y += 132
  }

  // Section 1: Schedule
  drawSectionHeading(isZh ? '一、今日工作日程概览' : '1. Today Schedule Overview')
  for (const item of data.schedule) {
    ensureSpace(58)
    const { ctx } = current
    ctx.fillStyle = '#F8FAFE'
    drawRoundedRect(ctx, MARGIN_X, y, CONTENT_W, 48, 10)
    ctx.fill()
    ctx.fillStyle = '#0F172A'
    ctx.font = `600 20px ${FONT_STACK}`
    ctx.fillText(item.title, MARGIN_X + 18, y + 31)

    ctx.fillStyle = '#64748B'
    ctx.font = `400 18px ${FONT_STACK}`
    ctx.fillText(item.detail, MARGIN_X + 340, y + 31)

    const statusText = item.arranged ? (isZh ? '已安排' : 'Arranged') : (isZh ? '未开始' : 'Pending')
    ctx.fillStyle = item.arranged ? '#15803D' : '#2563EB'
    ctx.font = `600 18px ${FONT_STACK}`
    ctx.fillText(statusText, MARGIN_X + CONTENT_W - 110, y + 31)
    y += 58
  }
  y += 14

  // Section 2: Risk Alerts
  drawSectionHeading(isZh ? '二、重点风险预警清单' : '2. Active Risk Alerts')
  for (const alert of data.riskAlerts) {
    ensureSpace(84)
    const { ctx } = current
    ctx.fillStyle = '#FFFFFF'
    drawRoundedRect(ctx, MARGIN_X, y, CONTENT_W, 74, 12)
    ctx.fill()
    ctx.strokeStyle = '#E2EBF5'
    ctx.lineWidth = 1.5
    ctx.stroke()

    const badgeBg =
      alert.level === 'high' ? '#FEE2E2' : alert.level === 'medium' ? '#FEF3C7' : '#DBEAFE'
    const badgeFg =
      alert.level === 'high' ? '#DC2626' : alert.level === 'medium' ? '#B45309' : '#1D4ED8'
    const badgeLabel =
      alert.level === 'high'
        ? isZh ? '高风险' : 'High'
        : alert.level === 'medium'
          ? isZh ? '中风险' : 'Med'
          : isZh ? '低风险' : 'Low'

    ctx.fillStyle = badgeBg
    drawRoundedRect(ctx, MARGIN_X + 16, y + 18, 76, 34, 8)
    ctx.fill()
    ctx.fillStyle = badgeFg
    ctx.font = `700 17px ${FONT_STACK}`
    ctx.fillText(badgeLabel, MARGIN_X + 28, y + 41)

    ctx.fillStyle = '#0F172A'
    ctx.font = `600 21px ${FONT_STACK}`
    ctx.fillText(alert.title, MARGIN_X + 108, y + 33)

    ctx.fillStyle = '#475569'
    ctx.font = `400 17px ${FONT_STACK}`
    ctx.fillText(alert.subject, MARGIN_X + 108, y + 60)

    ctx.fillStyle = '#94A3B8'
    ctx.font = `400 16px ${FONT_STACK}`
    ctx.fillText(alert.raisedAt, MARGIN_X + CONTENT_W - 120, y + 33)
    y += 86
  }
  y += 14

  // Section 3: Category Share & NPL Summary
  drawSectionHeading(isZh ? '三、业务分类占比与不良认定分布' : '3. Category Share & NPL Summary')
  {
    ensureSpace(190)
    const { ctx } = current
    const summaryText = isZh
      ? `不良资产责任认定：总认定 ${data.nplStats.total} 项 · 尽职免责 ${data.nplStats.exempt} 项 · 失职追责 ${data.nplStats.liable} 项 · 转人工复核 ${data.nplStats.manual} 项`
      : `NPL Accountability: ${data.nplStats.total} total · ${data.nplStats.exempt} exempted · ${data.nplStats.liable} liable · ${data.nplStats.manual} manual`
    ctx.fillStyle = '#334155'
    ctx.font = `500 19px ${FONT_STACK}`
    ctx.fillText(summaryText, MARGIN_X, y + 20)
    y += 42

    const barColors = ['#2563EB', '#60A5FA', '#16A34A', '#D97706']
    data.categoryShare.forEach(([name, share], idx) => {
      ensureSpace(44)
      ctx.fillStyle = '#1E293B'
      ctx.font = `500 18px ${FONT_STACK}`
      ctx.fillText(name, MARGIN_X, y + 22)

      const trackX = MARGIN_X + 170
      const trackW = CONTENT_W - 260
      ctx.fillStyle = '#E8F0FA'
      drawRoundedRect(ctx, trackX, y + 8, trackW, 18, 9)
      ctx.fill()

      ctx.fillStyle = barColors[idx % barColors.length]!
      drawRoundedRect(ctx, trackX, y + 8, Math.max(18, (trackW * share) / 100), 18, 9)
      ctx.fill()

      ctx.fillStyle = '#0F172A'
      ctx.font = `700 18px ${FONT_STACK}`
      ctx.fillText(`${share}%`, trackX + trackW + 18, y + 22)
      y += 40
    })
    y += 14
  }

  // Section 4: FDE Projects
  if (data.fdeProjects.length > 0) {
    drawSectionHeading(isZh ? '四、关联 FDE 工程项目快照' : '4. Linked FDE Projects')
    for (const proj of data.fdeProjects) {
      ensureSpace(48)
      const { ctx } = current
      ctx.fillStyle = '#F8FAFE'
      drawRoundedRect(ctx, MARGIN_X, y, CONTENT_W, 42, 8)
      ctx.fill()
      ctx.fillStyle = '#0F172A'
      ctx.font = `600 19px ${FONT_STACK}`
      ctx.fillText(proj.name, MARGIN_X + 16, y + 27)
      ctx.fillStyle = '#64748B'
      ctx.font = `400 17px ${FONT_STACK}`
      ctx.fillText(proj.slug, MARGIN_X + 380, y + 27)
      ctx.fillStyle = '#1D4ED8'
      ctx.font = `600 17px ${FONT_STACK}`
      ctx.fillText(`branch: ${proj.active_branch}`, MARGIN_X + CONTENT_W - 190, y + 27)
      y += 50
    }
    y += 12
  }

  // Section 5: Workbench Analysis Records
  drawSectionHeading(
    data.fdeProjects.length > 0
      ? isZh ? '五、当前工作台业务分析记录' : '5. Workbench Analysis Records'
      : isZh ? '四、当前工作台业务分析记录' : '4. Workbench Analysis Records',
  )
  if (data.taskReplies.length === 0) {
    ensureSpace(50)
    const { ctx } = current
    ctx.fillStyle = '#64748B'
    ctx.font = `400 19px ${FONT_STACK}`
    ctx.fillText(
      isZh
        ? '当前会话尚未提交新的任务分析指令，已自动汇总实时日程、风险预警与平台运行概览。'
        : 'No ad-hoc prompt submitted in this session; compiled from live workbench metrics.',
      MARGIN_X,
      y + 24,
    )
    y += 44
  } else {
    data.taskReplies.forEach((record, index) => {
      const { ctx } = current
      ctx.font = `400 18px ${FONT_STACK}`
      const replyLines = wrapText(ctx, record.reply, CONTENT_W - 36)
      const blockH = 54 + replyLines.length * 28 + 18
      ensureSpace(blockH + 14)

      const pageCtx = current.ctx
      pageCtx.fillStyle = '#EFF6FF'
      drawRoundedRect(pageCtx, MARGIN_X, y, CONTENT_W, blockH, 12)
      pageCtx.fill()

      pageCtx.fillStyle = '#1E3A8A'
      pageCtx.font = `700 20px ${FONT_STACK}`
      pageCtx.fillText(`${index + 1}. ${record.prompt}`, MARGIN_X + 18, y + 34)

      pageCtx.fillStyle = '#1E293B'
      pageCtx.font = `400 18px ${FONT_STACK}`
      replyLines.forEach((line, lineIdx) => {
        pageCtx.fillText(line, MARGIN_X + 18, y + 66 + lineIdx * 28)
      })
      y += blockH + 14
    })
  }

  // Stamp page numbers on every page
  pages.forEach((page, idx) => {
    const { ctx } = page
    ctx.strokeStyle = '#E2EBF5'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(MARGIN_X, FOOTER_Y - 26)
    ctx.lineTo(MARGIN_X + CONTENT_W, FOOTER_Y - 26)
    ctx.stroke()

    ctx.fillStyle = '#94A3B8'
    ctx.font = `400 16px ${FONT_STACK}`
    ctx.fillText(
      isZh ? '随身秘书 · 业务分析报告（自动生成）' : 'Smart Secretary · Business Analysis Report',
      MARGIN_X,
      FOOTER_Y,
    )
    const pageLabel = isZh
      ? `第 ${idx + 1} / ${pages.length} 页`
      : `Page ${idx + 1} of ${pages.length}`
    ctx.fillText(pageLabel, MARGIN_X + CONTENT_W - 110, FOOTER_Y)
  })

  const jpegPages: PdfJpegPageInput[] = []
  for (const page of pages) {
    const bytes = await canvasToJpegBytes(page.canvas)
    jpegPages.push({ bytes, widthPx: PAGE_W, heightPx: PAGE_H })
  }

  const pdfBytes = buildPdfFromJpegPages(jpegPages)
  return new Blob([pdfBytes.slice()], { type: 'application/pdf' })
}

/**
 * Trigger a direct file download via a temporary object URL (safe inside
 * sandboxed iframes without window.open popups).
 */
export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 1500)
}
