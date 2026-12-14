#!/usr/bin/env node
/**
 * Air-gapped FDE Workbench Offline Delivery Packager & 0-CDN Auditor
 * Bundles static web dist, Windows/Linux start & stop scripts, external tool staging slots,
 * SHA-256 checksums, and a 10-second offline self-verification script.
 *
 * Usage:
 *   Full bundle:        node scripts/package-fde-offline.mjs [--out <dir>]
 *   Incremental patch:  node scripts/package-fde-offline.mjs --incremental [--base-manifest <path>] [--out <dir>]
 */
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const repoRoot = resolve(import.meta.dirname, '..')
const isIncremental = process.argv.includes('--incremental')
const baseManifestIdx = process.argv.indexOf('--base-manifest')
const baseManifestPath =
  baseManifestIdx >= 0 && process.argv[baseManifestIdx + 1]
    ? resolve(process.argv[baseManifestIdx + 1])
    : null
const outArgIdx = process.argv.indexOf('--out')
const outDir = resolve(
  outArgIdx >= 0 && process.argv[outArgIdx + 1]
    ? process.argv[outArgIdx + 1]
    : join(repoRoot, '.dsh-build', isIncremental ? 'fde-incremental-patch' : 'fde-offline-bundle'),
)

const FORBIDDEN_CDN_RE =
  /https?:\/\/(?:cdn\.tailwindcss\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)/i

function auditZeroCdn(targets) {
  const violations = []
  let scannedFiles = 0
  function scanFile(p) {
    if (!existsSync(p)) return
    scannedFiles += 1
    const text = readFileSync(p, 'utf8')
    const m = FORBIDDEN_CDN_RE.exec(text)
    if (m) violations.push({ file: p, match: m[0] })
  }
  function walk(dir) {
    if (!existsSync(dir)) return
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, ent.name)
      if (ent.isDirectory()) {
        walk(p)
      } else if (/\.(html|css|js|mjs)$/i.test(ent.name)) {
        scanFile(p)
      }
    }
  }
  for (const target of targets) {
    if (!existsSync(target)) continue
    if (/\.(html|css|js|mjs)$/i.test(target)) {
      scanFile(target)
    } else {
      walk(target)
    }
  }
  return { scannedFiles, violations, passed: violations.length === 0 }
}

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

function collectFilesRecursive(dir, relPrefix) {
  if (!existsSync(dir)) return []
  const list = []
  function walk(cur) {
    for (const ent of readdirSync(cur, { withFileTypes: true })) {
      const full = join(cur, ent.name)
      if (ent.isDirectory()) {
        walk(full)
      } else {
        const rel = `${relPrefix}/${relative(dir, full).replace(/\\/g, '/')}`
        list.push({ full, rel, bytes: statSync(full).size, sha256: sha256File(full) })
      }
    }
  }
  walk(dir)
  return list
}

if (isIncremental) {
  mkdirSync(outDir, { recursive: true })
  let baseChecksums = {}
  if (baseManifestPath && existsSync(baseManifestPath)) {
    try {
      const base = JSON.parse(readFileSync(baseManifestPath, 'utf8'))
      if (base && typeof base.checksums === 'object' && base.checksums) {
        baseChecksums = base.checksums
      } else if (Array.isArray(base?.deltaFiles)) {
        baseChecksums = Object.fromEntries(base.deltaFiles.map((f) => [f.path, f.sha256]))
      }
    } catch {
      baseChecksums = {}
    }
  }

  const candidates = []
  const rootDist = join(repoRoot, 'dist')
  if (existsSync(rootDist)) {
    candidates.push(...collectFilesRecursive(rootDist, 'web-dist'))
  }
  const sharedSkillsDir = join(repoRoot, 'packages', 'fde-workbench', 'core', 'src', 'templates')
  if (existsSync(sharedSkillsDir)) {
    candidates.push(...collectFilesRecursive(sharedSkillsDir, 'skills/_shared'))
  }
  const overlayPatchSrc = join(repoRoot, 'fde-workbench.patch.yml')
  if (existsSync(overlayPatchSrc)) {
    candidates.push({
      full: overlayPatchSrc,
      rel: 'fde-workbench.patch.yml',
      bytes: statSync(overlayPatchSrc).size,
      sha256: sha256File(overlayPatchSrc),
    })
  }

  const changed = candidates.filter((item) => baseChecksums[item.rel] !== item.sha256)
  for (const item of changed) {
    const dest = join(outDir, item.rel)
    mkdirSync(dirname(dest), { recursive: true })
    cpSync(item.full, dest, { force: true })
  }

  const cdnAudit = auditZeroCdn([join(repoRoot, 'index.html'), join(outDir, 'web-dist')])
  const totalBytes = changed.reduce((sum, item) => sum + item.bytes, 0)
  const bundleDigest = createHash('sha256')
    .update(changed.map((i) => `${i.rel}:${i.sha256}`).sort().join('\n') || 'empty-delta')
    .digest('hex')

  writeFileSync(
    join(outDir, 'inspect-site.mjs'),
    [
      '#!/usr/bin/env node',
      'import { existsSync, readFileSync } from "node:fs"',
      'import { join } from "node:path"',
      'const root = import.meta.dirname',
      'const baseUrl = process.env.FDE_SITE_URL || "http://127.0.0.1:3000"',
      'const t0 = Date.now()',
      'const manifest = JSON.parse(readFileSync(join(root, "incremental-manifest.json"), "utf8"))',
      'const checks = [',
      '  { name: "manifest-format", ok: manifest.format === "fde-incremental-patch/v1", detail: manifest.format },',
      '  { name: "zero-cdn-audit", ok: Boolean(manifest.zeroCdnAudit?.passed), detail: `${manifest.fileCount} delta files` },',
      '  { name: "node>=22", ok: Number(process.versions.node.split(".")[0]) >= 22, detail: process.version },',
      ']',
      'if (process.argv.includes("--live")) {',
      '  try {',
      '    const r = await fetch(`${baseUrl}/api/fde/health`, { signal: AbortSignal.timeout(4000) })',
      '    const d = await r.json()',
      '    checks.push({ name: "live-health", ok: r.ok && Boolean(d.ok), detail: `mode=${d.mode}` })',
      '  } catch (e) {',
      '    checks.push({ name: "live-health", ok: false, detail: String(e) })',
      '  }',
      '}',
      'const ok = checks.every((c) => c.ok)',
      'console.log(JSON.stringify({ ok, elapsedMs: Date.now() - t0, checks }, null, 2))',
      'if (!ok) process.exit(1)',
      '',
    ].join('\n'),
    'utf8',
  )

  const incManifest = {
    format: 'fde-incremental-patch/v1',
    mode: 'incremental',
    generatedAt: new Date().toISOString(),
    baseManifest: baseManifestPath,
    fileCount: changed.length,
    unchangedSkippedCount: candidates.length - changed.length,
    totalBytes,
    bundleDigest,
    zeroCdnAudit: cdnAudit,
    healthCheckScript: 'inspect-site.mjs',
    deltaFiles: changed.map(({ rel, bytes, sha256 }) => ({ path: rel, bytes, sha256 })),
    checksums: Object.fromEntries(changed.map((i) => [i.rel, i.sha256])),
  }

  const incManifestPath = join(outDir, 'incremental-manifest.json')
  writeFileSync(incManifestPath, JSON.stringify(incManifest, null, 2) + '\n', 'utf8')
  console.log(
    JSON.stringify(
      {
        ok: cdnAudit.passed,
        mode: 'incremental',
        outDir,
        manifestPath: incManifestPath,
        fileCount: changed.length,
        unchangedSkippedCount: candidates.length - changed.length,
        totalBytes,
        cdnAudit,
      },
      null,
      2,
    ),
  )
  process.exit(cdnAudit.passed ? 0 : 1)
}

mkdirSync(outDir, { recursive: true })
for (const sub of ['runtime/node', 'runtime/python', 'tools', 'eval-workbench']) {
  mkdirSync(join(outDir, sub), { recursive: true })
}

// Copy compiled frontend dist and out-of-tree DSH overlay patch into the offline delivery package
const rootDist = join(repoRoot, 'dist')
let bundledWebAssets = false
if (existsSync(rootDist)) {
  cpSync(rootDist, join(outDir, 'web-dist'), { recursive: true, force: true })
  bundledWebAssets = true
}
const overlayPatchSrc = join(repoRoot, 'fde-workbench.patch.yml')
const overlayPatchBundled = existsSync(overlayPatchSrc)
if (overlayPatchBundled) {
  cpSync(overlayPatchSrc, join(outDir, 'fde-workbench.patch.yml'), { force: true })
}

const cdnAudit = auditZeroCdn([
  join(repoRoot, 'index.html'),
  join(repoRoot, 'apps', 'web', 'index.html'),
  rootDist,
  join(repoRoot, 'apps', 'web', 'dist'),
  join(outDir, 'web-dist'),
])

const toolsRoot = process.env.FDE_TOOLS_ROOT ?? 'E:\\屹通\\tools'
const evalRuntimeRoot = process.env.FDE_EVAL_RUNTIME_ROOT ?? 'D:\\CodexRuntime\\yitong-agent-evaluation'

const externalToolPaths = {
  ontologyBuilder: join(toolsRoot, 'ontology-builder'),
  skillCreator: join(toolsRoot, 'skill-creator'),
  bompAgentEvaluator: join(toolsRoot, 'bomp-agent-evaluator'),
}

// Stage external local tools automatically when packaging on an intranet build host
const stagedTools = {}
for (const [key, srcPath] of Object.entries(externalToolPaths)) {
  const present = existsSync(srcPath)
  if (present) {
    cpSync(srcPath, join(outDir, 'tools', key), { recursive: true, force: true })
  }
  stagedTools[key] = { source: srcPath, present, bundled: present }
}

const evalWorkbenchBundled = existsSync(evalRuntimeRoot)

// Windows Start / Stop scripts
writeFileSync(
  join(outDir, 'start-fde.ps1'),
  [
    'param([string]$Mode = "fde", [int]$Port = 3080, [int]$EvalPort = 8798)',
    '$ErrorActionPreference = "Stop"',
    '$Root = $PSScriptRoot',
    '$env:DSH_WORKBENCH_MODE = $Mode',
    'if (-not $env:DSH_HOME) { $env:DSH_HOME = Join-Path $Root ".dsh-home" }',
    'if (-not $env:FDE_DATA_DIR) { $env:FDE_DATA_DIR = Join-Path $Root "fde-data" }',
    '$NodeBin = if (Test-Path (Join-Path $Root "runtime\\node\\node.exe")) { Join-Path $Root "runtime\\node\\node.exe" } else { "node" }',
    'if (Test-Path (Join-Path $Root "tools")) { $env:FDE_TOOLS_ROOT = Join-Path $Root "tools" }',
    '$env:FDE_EVAL_WORKBENCH_URL = "http://127.0.0.1:$EvalPort"',
    'Write-Host "[FDE Offline] Running 10s air-gapped self-check..."',
    '& $NodeBin (Join-Path $Root "verify-offline.mjs")',
    'Write-Host "[FDE Offline] Starting FDE Workbench (mode=$Mode, port=$Port)..."',
    '$proc = Start-Process -FilePath $NodeBin -ArgumentList @("--import","tsx/esm","server.ts") -PassThru -NoNewWindow',
    'Set-Content -Path (Join-Path $Root ".fde.pid") -Value $proc.Id',
    'Write-Host "[FDE Offline] Started PID=$($proc.Id) on http://127.0.0.1:$Port"',
    '',
  ].join('\n'),
  'utf8',
)

writeFileSync(
  join(outDir, 'stop-fde.ps1'),
  [
    '$ErrorActionPreference = "SilentlyContinue"',
    '$PidFile = Join-Path $PSScriptRoot ".fde.pid"',
    'if (Test-Path $PidFile) {',
    '  $pidVal = (Get-Content $PidFile -Raw).Trim()',
    '  if ($pidVal) { Stop-Process -Id ([int]$pidVal) -Force }',
    '  Remove-Item $PidFile -Force',
    '  Write-Host "[FDE Offline] Stopped PID=$pidVal"',
    '} else {',
    '  Write-Host "[FDE Offline] No running .fde.pid found."',
    '}',
    '',
  ].join('\n'),
  'utf8',
)

// Linux / Air-gapped container Start / Stop scripts
writeFileSync(
  join(outDir, 'start-fde.sh'),
  [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"',
    'MODE="${1:-fde}"',
    'PORT="${2:-3080}"',
    'export DSH_WORKBENCH_MODE="$MODE"',
    'export PORT="$PORT"',
    'export DSH_HOME="${DSH_HOME:-$ROOT_DIR/.dsh-home}"',
    'export FDE_DATA_DIR="${FDE_DATA_DIR:-$ROOT_DIR/fde-data}"',
    'NODE_BIN="${ROOT_DIR}/runtime/node/bin/node"',
    '[ -x "$NODE_BIN" ] || NODE_BIN="$(command -v node)"',
    'echo "[FDE Offline] Running 10s air-gapped self-check..."',
    '"$NODE_BIN" "$ROOT_DIR/verify-offline.mjs"',
    'echo "[FDE Offline] Starting FDE Workbench (mode=$MODE, port=$PORT)..."',
    'nohup "$NODE_BIN" --import tsx/esm server.ts > "$ROOT_DIR/fde-workbench.log" 2>&1 &',
    'echo $! > "$ROOT_DIR/.fde.pid"',
    'echo "[FDE Offline] Started PID=$(cat "$ROOT_DIR/.fde.pid") on http://127.0.0.1:$PORT"',
    '',
  ].join('\n'),
  'utf8',
)

writeFileSync(
  join(outDir, 'stop-fde.sh'),
  [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"',
    'if [ -f "$ROOT_DIR/.fde.pid" ]; then',
    '  PID="$(cat "$ROOT_DIR/.fde.pid")"',
    '  kill "$PID" 2>/dev/null || true',
    '  rm -f "$ROOT_DIR/.fde.pid"',
    '  echo "[FDE Offline] Stopped PID=$PID"',
    'else',
    '  echo "[FDE Offline] No running .fde.pid found."',
    'fi',
    '',
  ].join('\n'),
  'utf8',
)

// 10-second air-gapped pre-flight self-checker
writeFileSync(
  join(outDir, 'verify-offline.mjs'),
  [
    '#!/usr/bin/env node',
    'import { existsSync, readFileSync } from "node:fs"',
    'import { join } from "node:path"',
    'const root = import.meta.dirname',
    'const manifest = JSON.parse(readFileSync(join(root, "offline-bundle-manifest.json"), "utf8"))',
    'const nodeMajor = Number(process.versions.node.split(".")[0])',
    'const checks = [',
    '  { name: "node>=22", ok: nodeMajor >= 22, detail: process.version },',
    '  { name: "zero-cdn-audit", ok: Boolean(manifest.zeroCdnAudit?.passed), detail: `${manifest.zeroCdnAudit?.scannedFiles ?? 0} files scanned` },',
    '  { name: "web-dist-present", ok: existsSync(join(root, "web-dist", "index.html")), detail: "web-dist/index.html" },',
    '  { name: "overlay-patch-present", ok: existsSync(join(root, "fde-workbench.patch.yml")), detail: "fde-workbench.patch.yml (--patch)" },',
    '  { name: "scripts-present", ok: existsSync(join(root, "start-fde.ps1")) && existsSync(join(root, "start-fde.sh")), detail: "win+linux start/stop" },',
    ']',
    'console.log(JSON.stringify({ ok: checks.every((c) => c.ok), checks }, null, 2))',
    'if (!checks.every((c) => c.ok)) process.exit(1)',
    '',
  ].join('\n'),
  'utf8',
)

writeFileSync(
  join(outDir, 'README-OFFLINE.md'),
  [
    '# FDE 企业级智能体构建工作台 — 银行断网离线交付包',
    '',
    '## 目录说明',
    '- `web-dist/`：0 CDN 本地打包前端产物',
    '- `runtime/node/`：内置 Node.js >= 22.19 LTS 运行时落位目录',
    '- `runtime/python/`：内置 Python 3.11+ 独立运行环境落位目录',
    '- `tools/`：外部确定性工具落位目录（`ontology-builder`、`skill-creator`、`bomp-agent-evaluator`）',
    '- `eval-workbench/`：8798 评测工作台落位目录',
    '- `start-fde.ps1` / `stop-fde.ps1`：Windows 内网一键启停脚本',
    '- `start-fde.sh` / `stop-fde.sh`：Linux 内网一键启停脚本',
    '- `verify-offline.mjs`：10 秒离线就绪自检脚本',
    '',
    '## 快速启动',
    '```powershell',
    '.\\start-fde.ps1 -Mode fde -Port 3080 -EvalPort 8798',
    '```',
    '',
  ].join('\n'),
  'utf8',
)

const scriptNames = ['start-fde.ps1', 'stop-fde.ps1', 'start-fde.sh', 'stop-fde.sh', 'verify-offline.mjs', 'README-OFFLINE.md']
const checksums = Object.fromEntries(scriptNames.map((f) => [f, sha256File(join(outDir, f))]))

const manifest = {
  format: 'fde-airgapped-delivery/v2',
  generatedAt: new Date().toISOString(),
  nodeVersion: process.version,
  bundledWebAssets,
  zeroCdnAudit: cdnAudit,
  externalTools: stagedTools,
  evalWorkbench: {
    url: process.env.FDE_EVAL_WORKBENCH_URL ?? 'http://127.0.0.1:8798',
    runtimeRoot: evalRuntimeRoot,
    bundled: evalWorkbenchBundled,
  },
  startupScripts: ['start-fde.ps1', 'stop-fde.ps1', 'start-fde.sh', 'stop-fde.sh'],
  selfCheckScript: 'verify-offline.mjs',
  checksums,
}

const manifestPath = join(outDir, 'offline-bundle-manifest.json')
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ ok: cdnAudit.passed, outDir, manifestPath, bundledWebAssets, cdnAudit }, null, 2))
if (!cdnAudit.passed) process.exit(1)
