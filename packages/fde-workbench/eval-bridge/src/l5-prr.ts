import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { buildPrrDocxBuffer, buildPrrPdfBuffer } from './prr-document.ts'

export interface ShadowSample {
  id: string
  question: string
}

export interface ShadowReplayInput {
  samples: ShadowSample[]
  concurrency?: number
  invoke: (sample: ShadowSample) => Promise<{
    ok: boolean
    elapsedMs: number
    inputTokens?: number
    outputTokens?: number
  }>
  pricePer1kInput?: number
  pricePer1kOutput?: number
}

export interface ShadowReplayStats {
  total: number
  failed: number
  failureRate: number
  p50Ms: number | null
  p95Ms: number | null
  maxMs: number | null
  actualConcurrency: number
  inputTokens: number
  outputTokens: number
  estimatedCost: number | null
}

function percentile(sortedAsc: number[], p: number): number | null {
  if (sortedAsc.length === 0) return null
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.ceil(p * sortedAsc.length) - 1))
  return sortedAsc[idx]!
}

/**
 * L5 Shadow Traffic Replay:
 * - Capped concurrency (1..10) to protect intranet GPUs
 * - Records every attempt including failures in latency distribution
 * - Computes exact P95 = t[ceil(0.95*n)-1] and token cost (null if price missing)
 */
export async function runShadowReplay(input: ShadowReplayInput): Promise<ShadowReplayStats> {
  const maxConc = Math.max(1, Math.min(10, input.concurrency ?? 2))
  const total = input.samples.length
  const latencies: number[] = []
  let failed = 0
  let inputTokens = 0
  let outputTokens = 0
  let inFlight = 0
  let actualConcurrency = 0
  let cursor = 0

  async function worker(): Promise<void> {
    while (cursor < total) {
      const sample = input.samples[cursor]!
      cursor += 1
      inFlight += 1
      if (inFlight > actualConcurrency) actualConcurrency = inFlight
      const startedAt = Date.now()
      try {
        const res = await input.invoke(sample)
        latencies.push(res.elapsedMs >= 0 ? res.elapsedMs : Date.now() - startedAt)
        if (!res.ok) failed += 1
        inputTokens += res.inputTokens ?? 0
        outputTokens += res.outputTokens ?? 0
      } catch {
        latencies.push(Date.now() - startedAt)
        failed += 1
      } finally {
        inFlight -= 1
      }
    }
  }

  const workers = Array.from({ length: Math.min(maxConc, Math.max(1, total)) }, () => worker())
  await Promise.all(workers)

  const sorted = [...latencies].sort((a, b) => a - b)
  const hasPrice =
    typeof input.pricePer1kInput === 'number' && typeof input.pricePer1kOutput === 'number'
  const estimatedCost = hasPrice
    ? Number(
        (
          (inputTokens / 1000) * input.pricePer1kInput! +
          (outputTokens / 1000) * input.pricePer1kOutput!
        ).toFixed(4),
      )
    : null

  return {
    total,
    failed,
    failureRate: total === 0 ? 0 : Number((failed / total).toFixed(4)),
    p50Ms: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
    maxMs: sorted.length > 0 ? sorted[sorted.length - 1]! : null,
    actualConcurrency,
    inputTokens,
    outputTokens,
    estimatedCost,
  }
}

export type PrrExportFormat = 'md' | 'docx' | 'pdf'

export interface PrrReportInput {
  projectSlug: string
  projectName: string
  branchName: string
  commitSha: string
  gateSummary: Record<string, string>
  shadowStats?: ShadowReplayStats | null
  slaMaxP95Ms?: number
  format?: PrrExportFormat
}

export interface PrrExportResult {
  relativePath: string
  absolutePath: string
  filename: string
  format: PrrExportFormat
  mimeType: string
  digest: string
  content: string
  contentBase64: string
}

/**
 * Export Production Readiness Review (PRR) report (.md / .docx / .pdf) with SHA-256 digest
 * into evals/releases/. Export does NOT equal production approval.
 */
export function exportPrrReport(
  workspacePath: string,
  input: PrrReportInput,
): PrrExportResult {
  const format: PrrExportFormat = input.format ?? 'md'
  const slaLimit = input.slaMaxP95Ms ?? 25000
  const s = input.shadowStats
  const slaPass = s && s.p95Ms !== null ? s.p95Ms <= slaLimit && s.failureRate <= 0.02 : false

  const lines = [
    `# 生产就绪度报告（PRR）— ${input.projectName}`,
    '',
    `- **项目标识**：\`${input.projectSlug}\``,
    `- **发布分支**：\`${input.branchName}\`（Commit: \`${input.commitSha}\`）`,
    `- **生成时间**：${new Date().toISOString()}`,
    '- **放行状态**：`PENDING_HUMAN_APPROVAL`（本报告仅作客观证据，须经人工审批签字后方可放行）',
    '',
    '## 一、L0–L4 工程门禁汇总',
    '',
    '| 门禁层级 | 状态 |',
    '| --- | --- |',
    ...Object.entries(input.gateSummary).map(([k, v]) => `| ${k} | ${v} |`),
    '',
    '## 二、L5 影子流量压测与成本核算',
    '',
    s
      ? [
          `- **总样本数**：${s.total}，**失败数**：${s.failed}（失败率 ${(s.failureRate * 100).toFixed(2)}%）`,
          `- **实测并发**：${s.actualConcurrency}`,
          `- **延迟分布**：P50 = ${s.p50Ms ?? 'N/A'} ms · **P95 = ${s.p95Ms ?? 'N/A'} ms**（SLA 阈值 <= ${slaLimit} ms）· Max = ${s.maxMs ?? 'N/A'} ms`,
          `- **Token 消耗**：Input ${s.inputTokens} / Output ${s.outputTokens} · 估算成本：${s.estimatedCost ?? '未知（未配置单价）'}`,
          `- **L5 SLA 判定**：${slaPass ? 'PASS' : 'NEEDS_REVIEW'}`,
        ].join('\n')
      : '- 尚未执行 L5 影子流量压测。',
    '',
    '## 三、人工审批签字栏',
    '',
    '- 业务负责人：__________________ 日期：__________',
    '- 安全/运维审批：________________ 日期：__________',
    '',
  ]

  const content = lines.join('\n')
  const baseDigest = createHash('sha256').update(content, 'utf8').digest('hex')
  const releasesDir = join(workspacePath, 'evals', 'releases')
  mkdirSync(releasesDir, { recursive: true })

  const stamp = Date.now()
  let buffer: Buffer
  let mimeType: string
  let filename: string

  if (format === 'docx') {
    buffer = buildPrrDocxBuffer(input, baseDigest)
    mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    filename = `PRR-${input.projectSlug}-${stamp}.docx`
  } else if (format === 'pdf') {
    buffer = buildPrrPdfBuffer(input, baseDigest)
    mimeType = 'application/pdf'
    filename = `PRR-${input.projectSlug}-${stamp}.pdf`
  } else {
    buffer = Buffer.from(content, 'utf8')
    mimeType = 'text/markdown;charset=utf-8'
    filename = `PRR-${input.projectSlug}-${stamp}.md`
  }

  const digest = createHash('sha256').update(buffer).digest('hex')
  const absolutePath = join(releasesDir, filename)
  writeFileSync(absolutePath, buffer)

  return {
    relativePath: relative(workspacePath, absolutePath).replace(/\\/g, '/'),
    absolutePath,
    filename,
    format,
    mimeType,
    digest,
    content,
    contentBase64: buffer.toString('base64'),
  }
}
