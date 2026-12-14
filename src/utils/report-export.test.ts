import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildBusinessReportMarkdown,
  buildPdfFromJpegPages,
  buildReportFilename,
  type BusinessAnalysisReportData,
} from './report-export.ts'

const SAMPLE_DATA: BusinessAnalysisReportData = {
  generatedAt: new Date(2026, 11, 13, 19, 40),
  locale: 'zh',
  activeExpert: {
    name: '风险识别',
    category: '风险管理',
    department: '授信风控部',
    summary: '识别交易、客户与流程风险',
  },
  schedule: [
    { title: '经营分析会', detail: '会议室A · 09:30', arranged: false },
    { title: '支行例会', detail: '会议室A · 明日10:00', arranged: true },
  ],
  riskAlerts: [
    {
      title: '抵押物评估值虚高',
      subject: '杭州远景精密机械有限公司 · 高于同地段 32%',
      level: 'high',
      raisedAt: '今天 09:42',
    },
    {
      title: '借款人新增他行融资',
      subject: '东莞市鑫达五金制品有限公司 · 新增 1200 万元',
      level: 'low',
      raisedAt: '昨天 16:30',
    },
  ],
  nplStats: { total: 39, exempt: 3, liable: 33, manual: 3 },
  weeklyTasks: [36, 54, 42, 68, 58, 82, 72],
  categoryShare: [
    ['客户服务', 35],
    ['风险管理', 28],
  ],
  sessionCount: 6,
  favoriteNames: ['不良资产责任认定'],
  recentNames: ['风险识别'],
  taskReplies: [
    {
      prompt: '汇总今日高风险预警处置建议',
      reply: '已核查杭州远景精密机械有限公司抵押物评估偏差，建议启动二次复评。',
    },
  ],
  fdeProjects: [{ name: '零售CRM智能体', slug: 'retail-crm', active_branch: 'main' }],
}

test('buildReportFilename generates localized timestamped names', () => {
  const date = new Date(2026, 11, 13, 9, 5)
  assert.equal(buildReportFilename(date, 'md', 'zh'), '业务分析报告_20261213_0905.md')
  assert.equal(buildReportFilename(date, 'pdf', 'zh'), '业务分析报告_20261213_0905.pdf')
  assert.equal(
    buildReportFilename(date, 'pdf', 'en'),
    'business-analysis-report_20261213_0905.pdf',
  )
})

test('buildBusinessReportMarkdown renders all sections, tables, and task replies', () => {
  const md = buildBusinessReportMarkdown(SAMPLE_DATA)
  assert.match(md, /# 随身秘书 · 当前业务分析报告/)
  assert.match(md, /2026-12-13 19:40/)
  assert.match(md, /风险识别（授信风控部）/)
  assert.match(md, /经营分析会/)
  assert.match(md, /抵押物评估值虚高/)
  assert.match(md, /高风险/)
  assert.match(md, /总认定 39 项/)
  assert.match(md, /零售CRM智能体/)
  assert.match(md, /汇总今日高风险预警处置建议/)
  assert.match(md, /建议启动二次复评/)
})

test('buildPdfFromJpegPages produces valid multi-page PDF 1.4 binary', () => {
  const fakeJpeg1 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9])
  const fakeJpeg2 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x12, 0x01, 0xff, 0xd9])
  const pdf = buildPdfFromJpegPages([
    { bytes: fakeJpeg1, widthPx: 1240, heightPx: 1754 },
    { bytes: fakeJpeg2, widthPx: 1240, heightPx: 1754 },
  ])
  const text = new TextDecoder('latin1').decode(pdf)
  assert.ok(text.startsWith('%PDF-1.4\n'))
  assert.ok(text.includes('/Type /Catalog /Pages 2 0 R'))
  assert.ok(text.includes('/Count 2'))
  assert.ok(text.includes('/Filter /DCTDecode'))
  assert.ok(text.includes('xref\n0 9\n'))
  assert.ok(text.trimEnd().endsWith('%%EOF'))
})
