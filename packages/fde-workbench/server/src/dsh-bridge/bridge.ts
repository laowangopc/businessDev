import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type {
  DshFeedbackEvent,
  HostCapabilitiesReport,
  HostDeploymentMode,
  IFdeHostBridge,
  LaunchFixSessionRequest,
  LaunchFixSessionResult,
  McpDiscoveryResult,
  McpServerDescriptor,
  RuntimeTraceSpan,
} from './types.ts'

/**
 * Minimal structural duck-type for any DSH Cordis context.
 * Intentionally does NOT import `@deepseek-ai/cordis` or any `@deepseek-ai/dsh-*`
 * runtime package so upstream DSH breaking changes cannot break compilation of
 * this anti-corruption layer.
 */
export interface WeakCordisContextLike {
  get?: (serviceName: string) => unknown
  [key: string]: unknown
}

export interface HostBridgeOptions {
  deploymentMode: HostDeploymentMode
  dataDir: string
  dshHome: string
  dshVersion?: string | null
  mcpConfigPath?: string
  overlayPatchPath?: string
  cordisCtx?: WeakCordisContextLike | null
}

function isPathInside(childPath: string, parentPath: string): boolean {
  const c = resolve(childPath)
  const p = resolve(parentPath)
  return c === p || c.startsWith(`${p}/`) || c.startsWith(`${p}\\`)
}

function safeGetService(ctx: WeakCordisContextLike | null | undefined, name: string): unknown {
  if (!ctx) return undefined
  try {
    if (typeof ctx.get === 'function') {
      const fromGet = ctx.get(name)
      if (fromGet !== undefined) return fromGet
    }
    return ctx[name]
  } catch {
    return undefined
  }
}

function buildFixPrompt(req: LaunchFixSessionRequest): string {
  const protectedLine =
    req.protectedDomains && req.protectedDomains.length > 0
      ? `只读保护域（严禁写操作）：${req.protectedDomains.join(', ')}`
      : '只读保护域：遵循项目 protectedDomains 配置'
  return [
    `[FDE 自治修复任务] 项目：${req.projectName} (${req.projectSlug})`,
    `工作区路径：${req.workspacePath}`,
    `当前 Git 分支：${req.branch}`,
    req.gateLevel ? `触发门禁级别：${req.gateLevel}` : null,
    req.recommendedModel ? `建议执行槽位模型（Fast/Tool）：${req.recommendedModel}` : null,
    protectedLine,
    `待修复问题摘要：${req.issueSummary}`,
    '执行约束：仅修改当前工作区内的规则/Skill/配方文件，修改后执行确定性校验并保留 Git Diff 供人工确认。',
  ]
    .filter(Boolean)
    .join('\n')
}

function readStandardMcpConfig(configPath: string): McpServerDescriptor[] | null {
  if (!existsSync(configPath)) return null
  try {
    const raw = JSON.parse(readFileSync(configPath, 'utf8')) as {
      mcpServers?: Record<string, { command?: string; url?: string; transport?: string; args?: string[] }>
      servers?: Array<{ id?: string; name?: string; command?: string; url?: string; transport?: string }>
    }
    const out: McpServerDescriptor[] = []
    if (raw.mcpServers && typeof raw.mcpServers === 'object') {
      for (const [name, cfg] of Object.entries(raw.mcpServers)) {
        const transport =
          cfg.transport === 'http' || cfg.transport === 'sse' || cfg.transport === 'stdio'
            ? cfg.transport
            : cfg.url
              ? 'http'
              : cfg.command
                ? 'stdio'
                : 'unknown'
        out.push({
          id: name,
          name,
          transport,
          endpointOrCommand: cfg.url ?? [cfg.command, ...(cfg.args ?? [])].filter(Boolean).join(' '),
          status: 'configured',
          source: 'mcp_config_file',
        })
      }
      return out
    }
    if (Array.isArray(raw.servers)) {
      for (const item of raw.servers) {
        const name = item.name ?? item.id ?? 'unnamed-mcp'
        out.push({
          id: item.id ?? name,
          name,
          transport:
            item.transport === 'http' || item.transport === 'sse' || item.transport === 'stdio'
              ? item.transport
              : item.url
                ? 'http'
                : 'stdio',
          endpointOrCommand: item.url ?? item.command ?? '',
          status: 'configured',
          source: 'mcp_config_file',
        })
      }
      return out
    }
    return []
  } catch {
    return null
  }
}

function parseOtlpAttributes(attrs: unknown): Record<string, string | number | boolean> {
  const result: Record<string, string | number | boolean> = {}
  if (!Array.isArray(attrs)) return result
  for (const item of attrs) {
    if (!item || typeof item !== 'object') continue
    const key = (item as { key?: unknown }).key
    const val = (item as { value?: Record<string, unknown> }).value
    if (typeof key !== 'string' || !val || typeof val !== 'object') continue
    if (typeof val.stringValue === 'string') result[key] = val.stringValue
    else if (typeof val.intValue === 'number' || typeof val.intValue === 'string') result[key] = Number(val.intValue)
    else if (typeof val.doubleValue === 'number') result[key] = val.doubleValue
    else if (typeof val.boolValue === 'boolean') result[key] = val.boolValue
  }
  return result
}

function extractSpansFromOtlpPayload(payload: unknown, defaultProjectId: string): RuntimeTraceSpan[] {
  if (!payload || typeof payload !== 'object') return []
  const spans: RuntimeTraceSpan[] = []
  const resourceSpans = (payload as { resourceSpans?: unknown[] }).resourceSpans
  if (Array.isArray(resourceSpans)) {
    for (const rs of resourceSpans) {
      if (!rs || typeof rs !== 'object') continue
      const resAttrs = parseOtlpAttributes((rs as { resource?: { attributes?: unknown } }).resource?.attributes)
      const serviceName = String(resAttrs['service.name'] ?? 'dsh-runtime')
      const scopeSpans = (rs as { scopeSpans?: unknown[] }).scopeSpans
      if (!Array.isArray(scopeSpans)) continue
      for (const ss of scopeSpans) {
        const rawSpans = (ss as { spans?: unknown[] })?.spans
        if (!Array.isArray(rawSpans)) continue
        for (const sp of rawSpans) {
          if (!sp || typeof sp !== 'object') continue
          const s = sp as Record<string, unknown>
          const attrs = { ...resAttrs, ...parseOtlpAttributes(s.attributes) }
          const startNano = Number(s.startTimeUnixNano ?? 0)
          const endNano = Number(s.endTimeUnixNano ?? 0)
          const startMs = startNano > 1e15 ? Math.floor(startNano / 1e6) : Date.now()
          const durationMs =
            endNano >= startNano && startNano > 0
              ? Math.max(1, Math.round((endNano - startNano) / 1e6))
              : Number(s.durationMs ?? 1)
          const statusCode = (s.status as { code?: number | string } | undefined)?.code
          const isErr = statusCode === 2 || statusCode === 'STATUS_CODE_ERROR'
          spans.push({
            traceId: String(s.traceId ?? `trace_${Date.now()}`),
            spanId: String(s.spanId ?? `span_${Math.random().toString(36).slice(2, 10)}`),
            ...(typeof s.parentSpanId === 'string' && s.parentSpanId ? { parentSpanId: s.parentSpanId } : {}),
            projectId: String(attrs['fde.project_id'] ?? defaultProjectId),
            name: String(s.name ?? 'unnamed.span'),
            serviceName,
            status: isErr ? 'error' : 'ok',
            startTimeMs: startMs,
            durationMs,
            attributes: attrs,
          })
        }
      }
    }
    return spans
  }

  // Fallback for flat span array format { spans: [...] }
  const flatSpans = (payload as { spans?: unknown[] }).spans
  if (Array.isArray(flatSpans)) {
    for (const sp of flatSpans) {
      if (!sp || typeof sp !== 'object') continue
      const s = sp as Record<string, unknown>
      spans.push({
        traceId: String(s.traceId ?? `trace_${Date.now()}`),
        spanId: String(s.spanId ?? `span_${Math.random().toString(36).slice(2, 10)}`),
        ...(typeof s.parentSpanId === 'string' && s.parentSpanId ? { parentSpanId: s.parentSpanId } : {}),
        projectId: String(s.projectId ?? defaultProjectId),
        name: String(s.name ?? 'fde.span'),
        serviceName: String(s.serviceName ?? 'dsh-runtime'),
        status: s.status === 'error' ? 'error' : 'ok',
        startTimeMs: Number(s.startTimeMs ?? Date.now()),
        durationMs: Number(s.durationMs ?? 1),
        attributes: (typeof s.attributes === 'object' && s.attributes !== null
          ? s.attributes
          : {}) as Record<string, string | number | boolean>,
      })
    }
  }
  return spans
}

export function createHostBridge(options: HostBridgeOptions): IFdeHostBridge {
  const mcpConfigPath =
    options.mcpConfigPath ?? process.env.FDE_MCP_CONFIG_PATH ?? join(options.dataDir, 'mcp-servers.json')
  const overlayPatchPath = options.overlayPatchPath ?? 'fde-workbench.patch.yml'
  const tracesLogPath = join(options.dataDir, 'runtime-traces.jsonl')
  const memoryTraces: RuntimeTraceSpan[] = []

  // Hydrate recent traces if present on disk
  if (existsSync(tracesLogPath)) {
    try {
      const lines = readFileSync(tracesLogPath, 'utf8').split(/\r?\n/).filter(Boolean).slice(-200)
      for (const line of lines) {
        const parsed = JSON.parse(line) as RuntimeTraceSpan
        if (parsed?.traceId && parsed?.spanId) memoryTraces.push(parsed)
      }
    } catch {
      // ignore corrupted historical trace lines
    }
  }

  const probeSessionService = (): { ok: boolean; service?: Record<string, unknown>; reason?: string } => {
    if (options.deploymentMode !== 'dsh_plugin' || !options.cordisCtx) {
      return {
        ok: false,
        reason: '当前运行于独立逃生模式（Standalone），未挂载 DSH 进程内会话控制器；已自动启用提示词复制降级。',
      }
    }
    const svc = safeGetService(options.cordisCtx, 'sessionController') as Record<string, unknown> | undefined
    if (!svc) {
      return {
        ok: false,
        reason: 'DSH 宿主未暴露 sessionController 服务（可能因 DSH 版本升级改名或按模式关闭），已安全降级。',
      }
    }
    if (typeof svc.createSession !== 'function' && typeof svc.launch !== 'function') {
      return {
        ok: false,
        reason: 'DSH sessionController 方法签名与 v1 防腐层不兼容（缺少 createSession/launch），已自动降级为提示词模式。',
      }
    }
    return { ok: true, service: svc }
  }

  const probeMcpRegistrySync = (): {
    mode: 'mcp_config_file' | 'dsh_bridge' | 'unavailable'
    serverCount: number
    reason?: string
  } => {
    const fileServers = readStandardMcpConfig(mcpConfigPath)
    if (fileServers !== null) {
      return { mode: 'mcp_config_file', serverCount: fileServers.length }
    }
    if (options.deploymentMode === 'dsh_plugin' && options.cordisCtx) {
      const svc = safeGetService(options.cordisCtx, 'mcpManager') as Record<string, unknown> | undefined
      if (svc && (typeof svc.listServers === 'function' || typeof svc.getServers === 'function')) {
        return { mode: 'dsh_bridge', serverCount: 0 }
      }
      return {
        mode: 'unavailable',
        serverCount: 0,
        reason: '未检测到本地标准 MCP 配置文件，且 DSH mcpManager 不可用或签名已变更。',
      }
    }
    return {
      mode: 'unavailable',
      serverCount: 0,
      reason: `未检测到标准 MCP 配置文件（可在 ${mcpConfigPath} 放置 mcp-servers.json 实现零耦合接入）。`,
    }
  }

  const probeFeedbackService = (): { ok: boolean; reason?: string } => {
    if (options.deploymentMode !== 'dsh_plugin' || !options.cordisCtx) {
      return {
        ok: false,
        reason: '独立模式下通过「评测与回流中心」人工/API 录入 Staging Diff，不依赖 DSH 内部反馈流。',
      }
    }
    const svc = safeGetService(options.cordisCtx, 'messageFeedback')
    if (!svc) {
      return {
        ok: false,
        reason: 'DSH 宿主未提供 messageFeedback 服务，已自动回退至标准 Staging Diff API 采集。',
      }
    }
    return { ok: true }
  }

  const getCapabilities = (): HostCapabilitiesReport => {
    const sessionProbe = probeSessionService()
    const mcpProbe = probeMcpRegistrySync()
    const feedbackProbe = probeFeedbackService()
    const dataDirIsolated = !isPathInside(options.dataDir, options.dshHome)
    const degradedReasons: string[] = []
    if (!sessionProbe.ok && sessionProbe.reason) degradedReasons.push(sessionProbe.reason)
    if (mcpProbe.mode === 'unavailable' && mcpProbe.reason) degradedReasons.push(mcpProbe.reason)
    if (!feedbackProbe.ok && feedbackProbe.reason) degradedReasons.push(feedbackProbe.reason)

    const checks = [
      {
        name: 'core-http-contract',
        ok: true,
        detail:
          options.deploymentMode === 'dsh_plugin'
            ? 'Cordis 仅强依赖 webServer（零内部服务强注入）'
            : '独立 Node/Express 逃生舱模式运行正常',
      },
      {
        name: 'data-volume-isolation',
        ok: dataDirIsolated,
        detail: dataDirIsolated
          ? `数据卷已与 DSH_HOME 隔离 (${options.dataDir})`
          : `当前数据目录位于 DSH_HOME 内 (${options.dataDir})，生产升级建议设置独立 FDE_DATA_DIR`,
      },
      {
        name: 'otlp-standard-trace-receiver',
        ok: true,
        detail: '已就绪标准 OpenTelemetry OTLP/HTTP-JSON 轨迹接收端点 (/api/fde/otel/v1/traces)',
      },
      {
        name: 'optional-dsh-bridge-safety',
        ok: true,
        detail:
          degradedReasons.length === 0
            ? '所有 DSH 可选桥接服务均可用'
            : `检测到 ${degradedReasons.length} 项可选底座能力处于优雅降级状态（核心工作台 100% 正常）`,
      },
    ]

    return {
      bridgeVersion: 'v1',
      deploymentMode: options.deploymentMode,
      dshVersion: options.dshVersion ?? process.env.DSH_CLIENT_VERSION ?? null,
      dataDir: options.dataDir,
      dshHome: options.dshHome,
      dataDirIsolatedFromDshHome: dataDirIsolated,
      overlayPatchPath,
      coreContracts: {
        webServer: true,
        dataVolume: existsSync(options.dataDir),
      },
      capabilities: {
        autonomousSession: {
          available: sessionProbe.ok,
          mode: sessionProbe.ok ? 'dsh_bridge' : 'degraded_prompt_copy',
          ...(sessionProbe.reason ? { reason: sessionProbe.reason } : {}),
        },
        mcpRegistry: {
          available: mcpProbe.mode !== 'unavailable',
          mode: mcpProbe.mode,
          serverCount: mcpProbe.serverCount,
          ...(mcpProbe.reason ? { reason: mcpProbe.reason } : {}),
        },
        otlpTraces: {
          available: true,
          protocol: 'otlp/http-json',
          endpoint: '/api/fde/otel/v1/traces',
          ingestedCount: memoryTraces.length,
        },
        feedbackStream: {
          available: feedbackProbe.ok,
          mode: feedbackProbe.ok ? 'dsh_bridge' : 'manual_diff',
          ...(feedbackProbe.reason ? { reason: feedbackProbe.reason } : {}),
        },
      },
      degradedReasons,
      upgradeReadiness: {
        status: degradedReasons.length === 0 && dataDirIsolated ? 'ready' : 'degraded',
        checks,
      },
      probedAt: new Date().toISOString(),
    }
  }

  const listMcpServers = async (): Promise<McpDiscoveryResult> => {
    // 1. Protocol-First: standard MCP JSON file (zero coupling to DSH upgrades)
    const fileServers = readStandardMcpConfig(mcpConfigPath)
    if (fileServers !== null) {
      return { source: 'mcp_config_file', servers: fileServers }
    }

    // 2. Weak runtime probe of DSH mcpManager
    if (options.deploymentMode === 'dsh_plugin' && options.cordisCtx) {
      const svc = safeGetService(options.cordisCtx, 'mcpManager') as
        | { listServers?: () => unknown; getServers?: () => unknown }
        | undefined
      if (svc && (typeof svc.listServers === 'function' || typeof svc.getServers === 'function')) {
        try {
          const raw = await Promise.resolve(
            typeof svc.listServers === 'function' ? svc.listServers() : svc.getServers!(),
          )
          const list = Array.isArray(raw) ? raw : []
          const mapped: McpServerDescriptor[] = list.map((item, idx) => {
            const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
            return {
              id: String(rec.id ?? rec.name ?? `dsh-mcp-${idx + 1}`),
              name: String(rec.name ?? rec.id ?? `MCP-${idx + 1}`),
              transport:
                rec.transport === 'http' || rec.transport === 'sse' || rec.transport === 'stdio'
                  ? rec.transport
                  : 'unknown',
              endpointOrCommand: String(rec.url ?? rec.endpoint ?? rec.command ?? ''),
              status: rec.connected === true || rec.status === 'connected' ? 'connected' : 'configured',
              ...(typeof rec.toolCount === 'number' ? { toolCount: rec.toolCount } : {}),
              source: 'dsh_bridge',
            }
          })
          return { source: 'dsh_bridge', servers: mapped }
        } catch (err) {
          return {
            source: 'none',
            servers: [],
            degradedReason: `DSH mcpManager 调用异常（可能因 DSH 升级变更接口），已优雅降级：${
              err instanceof Error ? err.message : String(err)
            }`,
          }
        }
      }
    }

    return {
      source: 'none',
      servers: [],
      degradedReason: `未发现标准 MCP 配置文件 (${mcpConfigPath}) 且 DSH mcpManager 不可用。`,
    }
  }

  const launchAutonomousFixSession = async (
    req: LaunchFixSessionRequest,
  ): Promise<LaunchFixSessionResult> => {
    const fixPrompt = buildFixPrompt(req)
    const sessionProbe = probeSessionService()
    if (sessionProbe.ok && sessionProbe.service) {
      try {
        const svc = sessionProbe.service as {
          createSession?: (args: Record<string, unknown>) => unknown
          launch?: (args: Record<string, unknown>) => unknown
        }
        const payload = {
          workspacePath: req.workspacePath,
          branch: req.branch,
          model: req.recommendedModel ?? undefined,
          initialPrompt: fixPrompt,
          metadata: { projectId: req.projectId, projectSlug: req.projectSlug, gateLevel: req.gateLevel },
        }
        const created = (await Promise.resolve(
          typeof svc.createSession === 'function' ? svc.createSession(payload) : svc.launch!(payload),
        )) as { id?: string; sessionId?: string } | string | undefined
        const sessionId =
          typeof created === 'string'
            ? created
            : created?.sessionId ?? created?.id ?? `dsh_sess_${Date.now()}`
        return {
          ok: true,
          mode: 'dsh_bridge',
          sessionId,
          workspacePath: req.workspacePath,
          branch: req.branch,
          recommendedModel: req.recommendedModel ?? null,
          fixPrompt,
        }
      } catch (err) {
        return {
          ok: true,
          mode: 'degraded_prompt_copy',
          workspacePath: req.workspacePath,
          branch: req.branch,
          recommendedModel: req.recommendedModel ?? null,
          fixPrompt,
          degradedReason: `DSH sessionController 调用失败（已自动降级为提示词复制模式）：${
            err instanceof Error ? err.message : String(err)
          }`,
        }
      }
    }

    return {
      ok: true,
      mode: 'degraded_prompt_copy',
      workspacePath: req.workspacePath,
      branch: req.branch,
      recommendedModel: req.recommendedModel ?? null,
      fixPrompt,
      ...(sessionProbe.reason ? { degradedReason: sessionProbe.reason } : {}),
    }
  }

  const ingestOtlpTraces = (
    payload: unknown,
    defaultProjectId = 'global',
  ): { acceptedSpans: number; spans: RuntimeTraceSpan[] } => {
    const parsed = extractSpansFromOtlpPayload(payload, defaultProjectId)
    if (parsed.length === 0) return { acceptedSpans: 0, spans: [] }
    mkdirSync(dirname(tracesLogPath), { recursive: true })
    for (const span of parsed) {
      memoryTraces.push(span)
      appendFileSync(tracesLogPath, `${JSON.stringify(span)}\n`, 'utf8')
    }
    if (memoryTraces.length > 500) {
      memoryTraces.splice(0, memoryTraces.length - 500)
    }
    return { acceptedSpans: parsed.length, spans: parsed }
  }

  const listTraces = (projectId?: string, limit = 50): RuntimeTraceSpan[] => {
    const filtered = projectId
      ? memoryTraces.filter((s) => s.projectId === projectId || s.projectId === 'global')
      : memoryTraces
    return filtered.slice(-Math.max(1, Math.min(200, limit))).reverse()
  }

  const subscribeMessageFeedback = (
    onFeedback: (event: DshFeedbackEvent) => void,
  ): (() => void) => {
    if (options.deploymentMode !== 'dsh_plugin' || !options.cordisCtx) {
      return () => {}
    }
    const svc = safeGetService(options.cordisCtx, 'messageFeedback') as
      | {
          subscribe?: (fn: (raw: unknown) => void) => unknown
          on?: (eventName: string, fn: (raw: unknown) => void) => unknown
          off?: (eventName: string, fn: (raw: unknown) => void) => unknown
          onFeedback?: (fn: (raw: unknown) => void) => unknown
        }
      | undefined
    if (!svc) return () => {}

    const handleRaw = (raw: unknown) => {
      try {
        const rec = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
        const rawRating = String(rec.rating ?? rec.type ?? rec.sentiment ?? 'down').toLowerCase()
        const rating: DshFeedbackEvent['rating'] =
          rawRating === 'up' || rawRating === 'positive'
            ? 'positive'
            : rawRating === 'negative'
              ? 'negative'
              : 'down'
        const normalized: DshFeedbackEvent = {
          ...(typeof rec.projectId === 'string' && rec.projectId ? { projectId: rec.projectId } : {}),
          ...(typeof rec.traceId === 'string' && rec.traceId ? { traceId: rec.traceId } : {}),
          ...(typeof rec.sessionId === 'string' && rec.sessionId ? { sessionId: rec.sessionId } : {}),
          ...(typeof rec.messageId === 'string' && rec.messageId ? { messageId: rec.messageId } : {}),
          ...(typeof rec.skillSlug === 'string' && rec.skillSlug ? { skillSlug: rec.skillSlug } : {}),
          rating,
          ...(typeof rec.reason === 'string' ? { reason: rec.reason } : {}),
          ...(typeof rec.comment === 'string' && !rec.reason ? { reason: rec.comment } : {}),
          ...(typeof rec.question === 'string' ? { question: rec.question } : {}),
          ...(typeof rec.prompt === 'string' && !rec.question ? { question: rec.prompt } : {}),
          ...(typeof rec.aiOutput === 'string' ? { aiOutput: rec.aiOutput } : {}),
          ...(typeof rec.answer === 'string' && !rec.aiOutput ? { aiOutput: rec.answer } : {}),
          ...(typeof rec.expectedCorrection === 'string'
            ? { expectedCorrection: rec.expectedCorrection }
            : {}),
          ...(typeof rec.reviewerId === 'string' ? { reviewerId: rec.reviewerId } : {}),
        }
        onFeedback(normalized)
      } catch {
        // Never allow malformed upstream feedback payloads to disrupt host execution
      }
    }

    try {
      if (typeof svc.subscribe === 'function') {
        const unsub = svc.subscribe(handleRaw)
        return typeof unsub === 'function' ? () => { try { (unsub as () => void)() } catch {} } : () => {}
      }
      if (typeof svc.onFeedback === 'function') {
        const unsub = svc.onFeedback(handleRaw)
        return typeof unsub === 'function' ? () => { try { (unsub as () => void)() } catch {} } : () => {}
      }
      if (typeof svc.on === 'function') {
        const unsub = svc.on('feedback', handleRaw)
        return () => {
          try {
            if (typeof unsub === 'function') (unsub as () => void)()
            else if (typeof svc.off === 'function') svc.off('feedback', handleRaw)
          } catch {
            // ignore dispose errors on upgraded hosts
          }
        }
      }
    } catch {
      // Gracefully degrade when DSH messageFeedback signature changes
    }
    return () => {}
  }

  return {
    getCapabilities,
    listMcpServers,
    launchAutonomousFixSession,
    ingestOtlpTraces,
    listTraces,
    subscribeMessageFeedback,
  }
}

export function createStandaloneHostBridge(options: {
  dataDir: string
  dshHome: string
  mcpConfigPath?: string
}): IFdeHostBridge {
  return createHostBridge({
    deploymentMode: 'standalone_escape_hatch',
    dataDir: options.dataDir,
    dshHome: options.dshHome,
    mcpConfigPath: options.mcpConfigPath,
  })
}

export function createDshCordisHostBridge(
  cordisCtx: WeakCordisContextLike,
  options: {
    dataDir: string
    dshHome: string
    dshVersion?: string | null
    mcpConfigPath?: string
  },
): IFdeHostBridge {
  return createHostBridge({
    deploymentMode: 'dsh_plugin',
    dataDir: options.dataDir,
    dshHome: options.dshHome,
    dshVersion: options.dshVersion,
    mcpConfigPath: options.mcpConfigPath,
    cordisCtx,
  })
}
