#!/usr/bin/env node
/**
 * Air-gapped FDE Workbench Offline Delivery Packager & 0-CDN Auditor
 * Usage: node scripts/package-fde-offline.mjs [--out <dir>]
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const repoRoot = resolve(import.meta.dirname, '..')
const outArgIdx = process.argv.indexOf('--out')
const outDir = resolve(
  outArgIdx >= 0 && process.argv[outArgIdx + 1]
    ? process.argv[outArgIdx + 1]
    : join(repoRoot, '.dsh-build', 'fde-offline-bundle'),
)

const FORBIDDEN_CDN_RE =
  /https?:\/\/(?:cdn\.tailwindcss\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)/i

function auditZeroCdn(distDir) {
  const violations = []
  let scannedFiles = 0
  function walk(dir) {
    if (!existsSync(dir)) return
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, ent.name)
      if (ent.isDirectory()) {
        walk(p)
      } else if (/\.(html|css|js|mjs)$/i.test(ent.name)) {
        scannedFiles += 1
        const text = readFileSync(p, 'utf8')
        const m = FORBIDDEN_CDN_RE.exec(text)
        if (m) violations.push({ file: p, match: m[0] })
      }
    }
  }
  walk(distDir)
  return { scannedFiles, violations, passed: violations.length === 0 }
}

mkdirSync(outDir, { recursive: true })
const webDist = join(repoRoot, 'apps', 'web', 'dist')
const cdnAudit = auditZeroCdn(webDist)

const toolsRoot = process.env.FDE_TOOLS_ROOT ?? 'E:\\屹通\\tools'
const manifest = {
  format: 'fde-airgapped-delivery/v1',
  generatedAt: new Date().toISOString(),
  nodeVersion: process.version,
  zeroCdnAudit: cdnAudit,
  externalTools: {
    ontologyBuilder: existsSync(join(toolsRoot, 'ontology-builder')),
    skillCreator: existsSync(join(toolsRoot, 'skill-creator')),
    bompAgentEvaluator: existsSync(join(toolsRoot, 'bomp-agent-evaluator')),
  },
  evalWorkbenchUrl: process.env.FDE_EVAL_WORKBENCH_URL ?? 'http://127.0.0.1:8798',
  startupScripts: ['start-fde.ps1', 'start-fde.sh'],
}

writeFileSync(
  join(outDir, 'start-fde.ps1'),
  [
    'param([string]$Mode = "fde", [int]$Port = 3080)',
    '$ErrorActionPreference = "Stop"',
    '$env:DSH_WORKBENCH_MODE = $Mode',
    'if (-not $env:DSH_HOME) { $env:DSH_HOME = Join-Path $PSScriptRoot ".dsh-home" }',
    'Write-Host "Starting FDE Workbench (mode=$Mode, port=$Port)..."',
    'node --import tsx/esm apps/cli/src/bin.ts web --port $Port',
    '',
  ].join('\n'),
  'utf8',
)

writeFileSync(
  join(outDir, 'start-fde.sh'),
  [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'MODE="${1:-fde}"',
    'PORT="${2:-3080}"',
    'export DSH_WORKBENCH_MODE="$MODE"',
    'export DSH_HOME="${DSH_HOME:-$(pwd)/.dsh-home}"',
    'echo "Starting FDE Workbench (mode=$MODE, port=$PORT)..."',
    'exec node --import tsx/esm apps/cli/src/bin.ts web --port "$PORT"',
    '',
  ].join('\n'),
  'utf8',
)

const manifestPath = join(outDir, 'offline-bundle-manifest.json')
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ ok: cdnAudit.passed, outDir, manifestPath, cdnAudit }, null, 2))
if (!cdnAudit.passed) process.exit(1)
