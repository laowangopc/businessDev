import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import {
  createDshCordisHostBridge,
  createStandaloneHostBridge,
  type HostCapabilitiesReport,
  type LaunchFixSessionResult,
  type McpDiscoveryResult,
} from './dsh-bridge/index.ts'
import { createDefaultFdeContext, createFdeRequestHandler } from './router.ts'

const repoRoot = resolve(import.meta.dirname, '..', '..', '..', '..')

function walkTsFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, ent.name)
    if (ent.isDirectory()) {
      if (ent.name === 'node_modules' || ent.name === 'dist' || ent.name === 'lib') continue
      out.push(...walkTsFiles(full))
    } else if (/\.(ts|tsx)$/.test(ent.name) && !ent.name.endsWith('.test.ts')) {
      out.push(full)
    }
  }
  return out
}

async function startTempServer(
  handler: ReturnType<typeof createFdeRequestHandler>,
): Promise<{ server: Server; baseUrl: string }> {
  const server = createServer((req, res) => {
    void handler(req, res)
  })
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  const addr = server.address() as { port: number }
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` }
}

test('DSH Upgrade Gate 1: out-of-tree fde-workbench.patch.yml exists and mounts both server & client overlays', () => {
  const patchPath = join(repoRoot, 'fde-workbench.patch.yml')
  assert.equal(existsSync(patchPath), true, 'fde-workbench.patch.yml must exist at repo root')
  const content = readFileSync(patchPath, 'utf8')
  assert.match(content, /id:\s*fde-workbench-server/)
  assert.match(content, /id:\s*fde-workbench-client/)
  assert.match(content, /inject:\s*\[webServer\]/)
  assert.match(content, /DSH_WORKBENCH_MODE/)
})

test('DSH Upgrade Gate 2: 90/10 boundary — core packages and studio views have ZERO upstream DSH imports', () => {
  const dshAgnosticDirs = [
    join(repoRoot, 'packages', 'fde-workbench', 'core', 'src'),
    join(repoRoot, 'packages', 'fde-workbench', 'llm-intranet', 'src'),
    join(repoRoot, 'packages', 'fde-workbench', 'runner', 'src'),
    join(repoRoot, 'packages', 'fde-workbench', 'platform-adapters', 'src'),
    join(repoRoot, 'packages', 'fde-workbench', 'eval-bridge', 'src'),
    join(repoRoot, 'packages', 'fde-workbench', 'client', 'src', 'client', 'studio'),
    join(repoRoot, 'packages', 'fde-workbench', 'client', 'src', 'client', 'studio-api'),
  ]
  const dshAgnosticFiles = [
    ...dshAgnosticDirs.flatMap(walkTsFiles),
    join(repoRoot, 'packages', 'fde-workbench', 'server', 'src', 'router.ts'),
    join(repoRoot, 'packages', 'fde-workbench', 'server', 'src', 'routes-bridge.ts'),
    join(repoRoot, 'packages', 'fde-workbench', 'server', 'src', 'routes-phase4.ts'),
    join(repoRoot, 'packages', 'fde-workbench', 'server', 'src', 'guardrail-middleware.ts'),
    join(repoRoot, 'packages', 'fde-workbench', 'server', 'src', 'dsh-bridge', 'bridge.ts'),
  ]

  // Forbidden upstream DSH imports (anything @deepseek-ai/* EXCEPT our own @deepseek-ai/dsh-fde-workbench-*)
  const forbiddenImportRe = /from\s+['"]@deepseek-ai\/(?!dsh-fde-workbench-)[^'"]+['"]/g
  const violations: Array<{ file: string; match: string }> = []

  for (const file of dshAgnosticFiles) {
    const src = readFileSync(file, 'utf8')
    const matches = src.match(forbiddenImportRe)
    if (matches) {
      for (const m of matches) {
        violations.push({ file, match: m })
      }
    }
  }
  assert.deepEqual(violations, [], `90/10 boundary violated by upstream DSH imports: ${JSON.stringify(violations)}`)
})

test('DSH Upgrade Gate 3: minimal Cordis hard inject invariants in server/index.ts and client/apply.ts', () => {
  const serverIndex = readFileSync(join(repoRoot, 'packages', 'fde-workbench', 'server', 'src', 'index.ts'), 'utf8')
  const clientApply = readFileSync(
    join(repoRoot, 'packages', 'fde-workbench', 'client', 'src', 'client', 'apply.ts'),
    'utf8',
  )
  assert.match(serverIndex, /export const inject = \['webServer'\] as const/)
  assert.match(clientApply, /export const inject = \['slots', 'layout', 'locale'\] as const/)
})

test('DSH Upgrade Gate 4: healthy DSH v0.2 mock delegates autonomous fix & MCP through anti-corruption bridge', async () => {
  const root = mkdtempSync(join(tmpdir(), 'fde-dsh-v02-'))
  const dshHome = join(root, 'dsh-home')
  const dataDir = join(root, 'external-fde-data')
  try {
    let capturedArgs: Record<string, unknown> | null = null
    const mockCtx = {
      get(serviceName: string) {
        if (serviceName === 'sessionController') {
          return {
            createSession(args: Record<string, unknown>) {
              capturedArgs = args
              return { sessionId: 'dsh_sess_mock_01' }
            },
          }
        }
        if (serviceName === 'mcpManager') {
          return {
            listServers: () => [
              { id: 'ecif-mcp', name: 'ECIF Core MCP', transport: 'http', url: 'http://127.0.0.1:9100/mcp', connected: true },
            ],
          }
        }
        if (serviceName === 'messageFeedback') {
          return { onFeedback: () => () => {} }
        }
        return undefined
      },
    }

    const hostBridge = createDshCordisHostBridge(mockCtx, {
      dataDir,
      dshHome,
      dshVersion: '0.2.3-alpha.4',
    })
    const fde = createDefaultFdeContext({ dataDir, mode: 'fde', hostBridge })
    const { server, baseUrl } = await startTempServer(createFdeRequestHandler(fde))

    try {
      const capRes = await fetch(`${baseUrl}/api/fde/host-capabilities`)
      assert.equal(capRes.status, 200)
      const cap = (await capRes.json()) as HostCapabilitiesReport
      assert.equal(cap.deploymentMode, 'dsh_plugin')
      assert.equal(cap.dataDirIsolatedFromDshHome, true)
      assert.equal(cap.capabilities.autonomousSession.available, true)
      assert.equal(cap.capabilities.mcpRegistry.available, true)
      assert.equal(cap.capabilities.feedbackStream.available, true)
      assert.equal(cap.upgradeReadiness.status, 'ready')

      const mcpRes = await fetch(`${baseUrl}/api/fde/dsh/mcp-servers`)
      const mcp = (await mcpRes.json()) as McpDiscoveryResult
      assert.equal(mcp.source, 'dsh_bridge')
      assert.equal(mcp.servers.length, 1)
      assert.equal(mcp.servers[0]?.id, 'ecif-mcp')

      const createProj = await fetch(`${baseUrl}/api/fde/projects`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug: 'retail-dsh-ok', name: '零售桥接测试' }),
      })
      const { project } = (await createProj.json()) as { project: { id: string } }

      const launchRes = await fetch(`${baseUrl}/api/fde/projects/${project.id}/dsh/launch-fix-session`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ issueSummary: '修复 L1 规则缺值判定', gateLevel: 'L1' }),
      })
      assert.equal(launchRes.status, 200)
      const launched = (await launchRes.json()) as LaunchFixSessionResult
      assert.equal(launched.mode, 'dsh_bridge')
      assert.equal(launched.sessionId, 'dsh_sess_mock_01')
      assert.ok(capturedArgs && typeof capturedArgs.workspacePath === 'string')
    } finally {
      server.close()
      fde.store.close()
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('DSH Upgrade Gate 5: breaking DSH v0.5 upgrade degrades gracefully without blocking FDE core or OTLP traces', async () => {
  const root = mkdtempSync(join(tmpdir(), 'fde-dsh-v05-break-'))
  const dshHome = join(root, 'dsh-home')
  const dataDir = join(root, 'external-fde-data')
  try {
    // Simulate a breaking DSH upgrade where internal services changed names/signatures or throw
    const breakingDshCtx = {
      get(serviceName: string) {
        if (serviceName === 'sessionController') {
          return { startNewV5Session: () => 'renamed-method' } // breaking signature change
        }
        if (serviceName === 'mcpManager') {
          return {
            listServers() {
              throw new Error('DSH 0.5 breaking change: listServers removed')
            },
          }
        }
        return undefined
      },
    }

    const hostBridge = createDshCordisHostBridge(breakingDshCtx, {
      dataDir,
      dshHome,
      dshVersion: '0.5.0-breaking',
    })
    const fde = createDefaultFdeContext({ dataDir, mode: 'fde', hostBridge })
    const { server, baseUrl } = await startTempServer(createFdeRequestHandler(fde))

    try {
      // 1. Capabilities endpoint still succeeds and clearly reports degraded reasons
      const capRes = await fetch(`${baseUrl}/api/fde/host-capabilities`)
      assert.equal(capRes.status, 200)
      const cap = (await capRes.json()) as HostCapabilitiesReport
      assert.equal(cap.capabilities.autonomousSession.available, false)
      assert.equal(cap.capabilities.autonomousSession.mode, 'degraded_prompt_copy')
      assert.ok(cap.degradedReasons.length >= 1)

      // 2. Breaking mcpManager does NOT crash HTTP endpoint
      const mcpRes = await fetch(`${baseUrl}/api/fde/dsh/mcp-servers`)
      assert.equal(mcpRes.status, 200)
      const mcp = (await mcpRes.json()) as McpDiscoveryResult
      assert.equal(mcp.source, 'none')
      assert.match(mcp.degradedReason ?? '', /优雅降级/)

      // 3. Core FDE project CRUD continues working 100% normally
      const projRes = await fetch(`${baseUrl}/api/fde/projects`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug: 'retail-upgrade-safe', name: 'DSH破坏性升级演练' }),
      })
      assert.equal(projRes.status, 201)
      const { project } = (await projRes.json()) as { project: { id: string } }

      // 4. Launch fix session gracefully degrades to copyable contextual prompt
      const fixRes = await fetch(`${baseUrl}/api/fde/projects/${project.id}/dsh/launch-fix-session`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ issueSummary: '修复多路由冲突', gateLevel: 'L2' }),
      })
      assert.equal(fixRes.status, 200)
      const fix = (await fixRes.json()) as LaunchFixSessionResult
      assert.equal(fix.ok, true)
      assert.equal(fix.mode, 'degraded_prompt_copy')
      assert.match(fix.fixPrompt, /retail-upgrade-safe/)

      // 5. Standard OTLP HTTP/JSON trace ingestor works regardless of DSH version
      const otlpRes = await fetch(`${baseUrl}/api/fde/otel/v1/traces`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          resourceSpans: [
            {
              resource: { attributes: [{ key: 'service.name', value: { stringValue: 'dsh-v05-runtime' } }] },
              scopeSpans: [
                {
                  spans: [
                    {
                      traceId: 'tr_otlp_001',
                      spanId: 'sp_otlp_001',
                      name: 'tool.ontology_query',
                      startTimeUnixNano: '1760000000000000000',
                      endTimeUnixNano: '1760000000240000000',
                      attributes: [{ key: 'fde.project_id', value: { stringValue: project.id } }],
                    },
                  ],
                },
              ],
            },
          ],
        }),
      })
      assert.equal(otlpRes.status, 200)
      const otlpJson = (await otlpRes.json()) as { ok: boolean; acceptedSpans: number }
      assert.equal(otlpJson.acceptedSpans, 1)

      const tracesRes = await fetch(`${baseUrl}/api/fde/projects/${project.id}/traces`)
      const tracesJson = (await tracesRes.json()) as { total: number; spans: Array<{ traceId: string; durationMs: number }> }
      assert.equal(tracesJson.total, 1)
      assert.equal(tracesJson.spans[0]?.traceId, 'tr_otlp_001')
      assert.equal(tracesJson.spans[0]?.durationMs, 240)
    } finally {
      server.close()
      fde.store.close()
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('DSH Upgrade Gate 6: Protocol-first MCP JSON config works in standalone escape-hatch mode', async () => {
  const root = mkdtempSync(join(tmpdir(), 'fde-standalone-mcp-'))
  const dshHome = join(root, 'dsh-home')
  const dataDir = join(root, 'external-fde-data')
  try {
    const mcpFile = join(root, 'mcp-servers.json')
    writeFileSync(
      mcpFile,
      JSON.stringify({
        mcpServers: {
          'bank-dws-readonly': { url: 'http://127.0.0.1:9200/mcp', transport: 'http' },
          'local-sql-profiler': { command: 'python3', args: ['profiler_mcp.py'] },
        },
      }),
      'utf8',
    )
    const bridge = createStandaloneHostBridge({ dataDir, dshHome, mcpConfigPath: mcpFile })
    const cap = bridge.getCapabilities()
    assert.equal(cap.deploymentMode, 'standalone_escape_hatch')
    assert.equal(cap.capabilities.mcpRegistry.mode, 'mcp_config_file')
    assert.equal(cap.capabilities.mcpRegistry.serverCount, 2)

    const mcp = await bridge.listMcpServers()
    assert.equal(mcp.source, 'mcp_config_file')
    assert.equal(mcp.servers.length, 2)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('DSH Upgrade Gate 7: Independent release manifest (§11.2) and messageFeedback auto-subscription with graceful degradation', () => {
  const manifestPath = join(repoRoot, 'fde-release-manifest.json')
  assert.equal(existsSync(manifestPath), true, 'fde-release-manifest.json must exist at repo root')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    version: string
    publishScope: string
    dshCompatRange: string
    overlayPatch: string
    standaloneEntry: string
    packages: Array<{ id: string; workspaceName: string; releaseAlias: string; path: string }>
  }
  assert.match(manifest.version, /^\d+\.\d+\.\d+/, 'independent SemVer version required')
  assert.equal(manifest.publishScope, '@fde-workbench')
  assert.equal(manifest.overlayPatch, 'fde-workbench.patch.yml')
  assert.equal(existsSync(join(repoRoot, manifest.standaloneEntry)), true)
  assert.equal(manifest.packages.length, 7)
  for (const pkg of manifest.packages) {
    const pkgJsonPath = join(repoRoot, pkg.path, 'package.json')
    assert.equal(existsSync(pkgJsonPath), true, `Missing package.json for ${pkg.id}`)
    const pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as { name: string }
    assert.equal(pkgJson.name, pkg.workspaceName)
    assert.match(pkg.releaseAlias, /^@fde-workbench\//)
  }

  // Healthy DSH messageFeedback stream auto-emits normalized events and unsubscribes cleanly
  const root = mkdtempSync(join(tmpdir(), 'fde-feedback-stream-'))
  const dshHome = join(root, 'dsh-home')
  const dataDir = join(root, 'external-fde-data')
  try {
    let listener: ((raw: unknown) => void) | null = null
    let unsubscribed = false
    const healthyCtx = {
      get(serviceName: string) {
        if (serviceName === 'messageFeedback') {
          return {
            subscribe(fn: (raw: unknown) => void) {
              listener = fn
              return () => {
                unsubscribed = true
              }
            },
          }
        }
        return undefined
      },
    }
    const bridge = createDshCordisHostBridge(healthyCtx, { dataDir, dshHome })
    const received: Array<{ traceId?: string; rating?: string; reason?: string }> = []
    const dispose = bridge.subscribeMessageFeedback?.((ev) => {
      received.push(ev)
    })
    assert.equal(typeof listener, 'function')
    listener!({
      traceId: 'tr_feedback_001',
      rating: 'down',
      reason: 'AUM 统计口径缺少理财在途资金',
      question: '查询客户最新 AUM',
      answer: '当前 AUM 为 120 万',
    })
    assert.equal(received.length, 1)
    assert.equal(received[0]?.traceId, 'tr_feedback_001')
    assert.equal(received[0]?.rating, 'down')
    dispose?.()
    assert.equal(unsubscribed, true)

    // Breaking DSH messageFeedback service degrades to a safe no-op without throwing
    const brokenCtx = {
      get(serviceName: string) {
        if (serviceName === 'messageFeedback') {
          return {
            subscribe() {
              throw new Error('DSH 0.6 breaking change: subscribe removed')
            },
          }
        }
        return undefined
      },
    }
    const brokenBridge = createDshCordisHostBridge(brokenCtx, { dataDir, dshHome })
    const noopDispose = brokenBridge.subscribeMessageFeedback?.(() => {})
    assert.equal(typeof noopDispose, 'function')
    assert.doesNotThrow(() => noopDispose?.())
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

