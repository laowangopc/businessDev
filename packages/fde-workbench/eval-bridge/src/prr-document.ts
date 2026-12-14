import { deflateRawSync } from 'node:zlib'
import type { PrrReportInput } from './l5-prr.ts'

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

/**
 * Pure zero-dependency ZIP archive writer (deflate + CRC32) for OOXML .docx generation.
 */
function buildZipArchive(entries: Array<{ name: string; content: Buffer }>): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8')
    const compressed = deflateRawSync(entry.content)
    const checksum = crc32(entry.content)

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0) // Local file header signature
    localHeader.writeUInt16LE(20, 4) // Version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6) // UTF-8 flag
    localHeader.writeUInt16LE(8, 8) // Deflate compression
    localHeader.writeUInt16LE(0, 10) // Mod time
    localHeader.writeUInt16LE(0, 12) // Mod date
    localHeader.writeUInt32LE(checksum, 14)
    localHeader.writeUInt32LE(compressed.length, 18)
    localHeader.writeUInt32LE(entry.content.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28)

    localParts.push(localHeader, nameBuf, compressed)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0) // Central directory signature
    centralHeader.writeUInt16LE(20, 4) // Version made by
    centralHeader.writeUInt16LE(20, 6) // Version needed
    centralHeader.writeUInt16LE(0x0800, 8) // UTF-8 flag
    centralHeader.writeUInt16LE(8, 10) // Deflate
    centralHeader.writeUInt16LE(0, 12)
    centralHeader.writeUInt16LE(0, 14)
    centralHeader.writeUInt32LE(checksum, 16)
    centralHeader.writeUInt32LE(compressed.length, 20)
    centralHeader.writeUInt32LE(entry.content.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt16LE(0, 34)
    centralHeader.writeUInt16LE(0, 36)
    centralHeader.writeUInt32LE(0, 38)
    centralHeader.writeUInt32LE(offset, 42)

    centralParts.push(centralHeader, nameBuf)
    offset += localHeader.length + nameBuf.length + compressed.length
  }

  const centralDir = Buffer.concat(centralParts)
  const endRecord = Buffer.alloc(22)
  endRecord.writeUInt32LE(0x06054b50, 0) // End of central directory signature
  endRecord.writeUInt16LE(0, 4)
  endRecord.writeUInt16LE(0, 6)
  endRecord.writeUInt16LE(entries.length, 8)
  endRecord.writeUInt16LE(entries.length, 10)
  endRecord.writeUInt32LE(centralDir.length, 12)
  endRecord.writeUInt32LE(offset, 16)
  endRecord.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, centralDir, endRecord])
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function xmlParagraph(text: string, options?: { bold?: boolean; sizeHalfPt?: number; colorHex?: string }): string {
  const rPrParts: string[] = []
  if (options?.bold) rPrParts.push('<w:b/>')
  if (options?.sizeHalfPt) {
    rPrParts.push(`<w:sz w:val="${options.sizeHalfPt}"/><w:szCs w:val="${options.sizeHalfPt}"/>`)
  }
  if (options?.colorHex) {
    rPrParts.push(`<w:color w:val="${options.colorHex}"/>`)
  }
  const rPr = rPrParts.length > 0 ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : ''
  return `<w:p><w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`
}

function xmlTableRow(cells: string[], isHeader = false): string {
  const cols = cells
    .map((cell) => {
      const shd = isHeader ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF2FF"/>' : ''
      const bold = isHeader ? '<w:b/>' : ''
      return `<w:tc><w:tcPr>${shd}<w:tcW w:w="4500" w:type="dxa"/></w:tcPr><w:p><w:r><w:rPr>${bold}<w:sz w:val="20"/></w:rPr><w:t xml:space="preserve">${escapeXml(cell)}</w:t></w:r></w:p></w:tc>`
    })
    .join('')
  return `<w:tr>${cols}</w:tr>`
}

/**
 * Pure zero-dependency OOXML (.docx) generator compliant with air-gapped banking requirements.
 */
export function buildPrrDocxBuffer(input: PrrReportInput, digest: string): Buffer {
  const slaLimit = input.slaMaxP95Ms ?? 25000
  const s = input.shadowStats
  const slaPass = s && s.p95Ms !== null ? s.p95Ms <= slaLimit && s.failureRate <= 0.02 : false
  const generatedAt = new Date().toISOString()

  const gateRows = [
    xmlTableRow(['门禁层级 (Gate Level)', '校验状态 (Status)'], true),
    ...Object.entries(input.gateSummary).map(([level, status]) => xmlTableRow([level, status])),
  ].join('')

  const bodyXml = [
    xmlParagraph(`生产就绪度报告 (PRR) — ${input.projectName}`, {
      bold: true,
      sizeHalfPt: 32,
      colorHex: '1D4ED8',
    }),
    xmlParagraph(`项目标识: ${input.projectSlug}   |   发布分支: ${input.branchName}   |   Commit: ${input.commitSha}`, {
      sizeHalfPt: 20,
      colorHex: '475569',
    }),
    xmlParagraph(`生成时间: ${generatedAt}   |   SHA-256 摘要: ${digest}`, {
      sizeHalfPt: 18,
      colorHex: '64748B',
    }),
    xmlParagraph('放行状态: PENDING_HUMAN_APPROVAL（本报告仅作客观工程证据，须经人工审批签字后方可放行）', {
      bold: true,
      sizeHalfPt: 20,
      colorHex: 'B45309',
    }),
    xmlParagraph(''),
    xmlParagraph('一、L0–L4 工程门禁汇总', { bold: true, sizeHalfPt: 26, colorHex: '0F172A' }),
    `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/></w:tblBorders></w:tblPr>${gateRows}</w:tbl>`,
    xmlParagraph(''),
    xmlParagraph('二、L5 影子流量压测与成本核算', { bold: true, sizeHalfPt: 26, colorHex: '0F172A' }),
    ...(s
      ? [
          xmlParagraph(
            `总样本数: ${s.total}  |  失败数: ${s.failed}  |  失败率: ${(s.failureRate * 100).toFixed(2)}%  |  实测并发: ${s.actualConcurrency}`,
            { sizeHalfPt: 20 },
          ),
          xmlParagraph(
            `延迟分布: P50 = ${s.p50Ms ?? 'N/A'} ms  |  P95 = ${s.p95Ms ?? 'N/A'} ms (SLA <= ${slaLimit} ms)  |  Max = ${s.maxMs ?? 'N/A'} ms`,
            { sizeHalfPt: 20 },
          ),
          xmlParagraph(
            `Token 消耗: Input ${s.inputTokens} / Output ${s.outputTokens}  |  估算成本: ${s.estimatedCost ?? '未知'}  |  SLA 判定: ${slaPass ? 'PASS' : 'NEEDS_REVIEW'}`,
            { sizeHalfPt: 20 },
          ),
        ]
      : [xmlParagraph('尚未执行 L5 影子流量压测。', { sizeHalfPt: 20 })]),
    xmlParagraph(''),
    xmlParagraph('三、人工审批签字栏', { bold: true, sizeHalfPt: 26, colorHex: '0F172A' }),
    xmlParagraph('业务负责人签字: ____________________________   日期: __________________', {
      sizeHalfPt: 20,
    }),
    xmlParagraph('安全/运维负责人签字: ________________________   日期: __________________', {
      sizeHalfPt: 20,
    }),
  ].join('\n')

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="Microsoft YaHei" w:hAnsi="Calibri"/><w:sz w:val="21"/></w:rPr>
  </w:style>
</w:styles>`

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyXml}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
  </w:body>
</w:document>`

  return buildZipArchive([
    { name: '[Content_Types].xml', content: Buffer.from(contentTypesXml, 'utf8') },
    { name: '_rels/.rels', content: Buffer.from(relsXml, 'utf8') },
    { name: 'word/_rels/document.xml.rels', content: Buffer.from(docRelsXml, 'utf8') },
    { name: 'word/styles.xml', content: Buffer.from(stylesXml, 'utf8') },
    { name: 'word/document.xml', content: Buffer.from(documentXml, 'utf8') },
  ])
}

function escapePdfAscii(text: string): string {
  // Strip non-ASCII chars gracefully or replace with safe printable text for Helvetica base-14 font
  return text
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
}

/**
 * Pure zero-dependency PDF 1.4 generator for signed Production Readiness Review (PRR) reports.
 */
export function buildPrrPdfBuffer(input: PrrReportInput, digest: string): Buffer {
  const slaLimit = input.slaMaxP95Ms ?? 25000
  const s = input.shadowStats
  const slaPass = s && s.p95Ms !== null ? s.p95Ms <= slaLimit && s.failureRate <= 0.02 : false
  const generatedAt = new Date().toISOString()

  const lines: Array<{ text: string; size: number; bold?: boolean; gap?: number }> = [
    { text: `Production Readiness Review (PRR) - ${input.projectSlug}`, size: 16, bold: true, gap: 22 },
    { text: `Branch: ${input.branchName}   |   Commit: ${input.commitSha}`, size: 10, gap: 15 },
    { text: `Generated At: ${generatedAt}`, size: 10, gap: 15 },
    { text: `SHA-256 Digest: ${digest}`, size: 9, gap: 15 },
    { text: 'Approval Gate: PENDING_HUMAN_APPROVAL (Objective Engineering Evidence)', size: 10, bold: true, gap: 22 },
    { text: '1. L0-L4 Engineering Gate Matrix', size: 13, bold: true, gap: 18 },
    ...Object.entries(input.gateSummary).map(([level, status]) => ({
      text: `   - ${level.padEnd(10, ' ')} : ${status}`,
      size: 10,
      gap: 14,
    })),
    { text: '', size: 10, gap: 10 },
    { text: '2. L5 Shadow Traffic Replay & SLA Cost Audit', size: 13, bold: true, gap: 18 },
    ...(s
      ? [
          {
            text: `   - Total Samples: ${s.total}   Failed: ${s.failed}   Failure Rate: ${(s.failureRate * 100).toFixed(2)}%`,
            size: 10,
            gap: 14,
          },
          {
            text: `   - Latency: P50=${s.p50Ms ?? 'N/A'}ms  P95=${s.p95Ms ?? 'N/A'}ms (SLA<=${slaLimit}ms)  Max=${s.maxMs ?? 'N/A'}ms`,
            size: 10,
            gap: 14,
          },
          {
            text: `   - Concurrency: ${s.actualConcurrency}   Tokens: in=${s.inputTokens} / out=${s.outputTokens}   Cost=${s.estimatedCost ?? 'N/A'}`,
            size: 10,
            gap: 14,
          },
          {
            text: `   - L5 SLA Verdict: ${slaPass ? 'PASS' : 'NEEDS_REVIEW'}`,
            size: 10,
            bold: true,
            gap: 20,
          },
        ]
      : [{ text: '   - L5 Shadow replay not yet executed.', size: 10, gap: 20 }]),
    { text: '3. Human Release Sign-Off', size: 13, bold: true, gap: 18 },
    { text: '   Business Owner: ___________________________   Date: ____________', size: 10, gap: 18 },
    { text: '   Security / Ops: ___________________________   Date: ____________', size: 10, gap: 18 },
  ]

  let y = 780
  const streamOps: string[] = [
    '0.09 0.30 0.85 rg',
    '48 806 500 3 re f',
    '0 0 0 rg',
  ]

  for (const line of lines) {
    if (line.text) {
      const font = line.bold ? '/F2' : '/F1'
      streamOps.push('BT', `${font} ${line.size} Tf`, `48 ${y} Td`, `(${escapePdfAscii(line.text)}) Tj`, 'ET')
    }
    y -= line.gap ?? 14
  }

  const streamContent = streamOps.join('\n')
  const streamBytes = Buffer.byteLength(streamContent, 'utf8')

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamBytes} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ]

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'binary')]
  const offsets: number[] = [0]
  let currentOffset = chunks[0]!.length

  for (const obj of objects) {
    offsets.push(currentOffset)
    const buf = Buffer.from(obj, 'utf8')
    chunks.push(buf)
    currentOffset += buf.length
  }

  const xrefOffset = currentOffset
  const xrefLines = [
    `xref\n0 ${objects.length + 1}\n`,
    '0000000000 65535 f \n',
    ...offsets.slice(1).map((off) => `${String(off).padStart(10, '0')} 00000 n \n`),
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  ]
  chunks.push(Buffer.from(xrefLines.join(''), 'utf8'))
  return Buffer.concat(chunks)
}
