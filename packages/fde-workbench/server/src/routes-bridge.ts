import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  runRuntimeGuardrails,
  type RuntimeGuardrailCheckInput,
} from '@deepseek-ai/dsh-fde-workbench-core'
import { selectIntranetLlmProfile } from '@deepseek-ai/dsh-fde-workbench-llm-intranet'
import {
  enforcePermission,
  matchRoute,
  readJsonBody,
  rejectEmpIdSpoofing,
  sendError,
  sendJson,
} from './http.ts'
import type { RuntimeTraceSpan } from './dsh-bridge/types.ts'
import type { FdeServerContext } from './router.ts'

function collectProjectProtectedDomains(fde: FdeServerContext, projectId: string): string[] {
  const connections = fde.store.listPlatformConnections(projectId)
  const list = Array.from(
    new Set(
      connections.flatMap((c) => {
        try {
          const parsed = JSON.parse(c.protected_domains_json || '[]') as unknown
          return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
        } catch {
          return []
        }
      }),
    ),
  )
  return list.length > 0 ? list : ['ipc_mfg_dd']
}

export async function handleBridgeRoutes(
  fde: FdeServerContext,
  method: string,
  pathname: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  // GET /api/fde/host-capabilities — DSH host contract & upgrade readiness probe
  if (method === 'GET' && pathname === '/api/fde/host-capabilities') {
    if (!fde.hostBridge) {
      sendError(res, 503, 'HOST_BRIDGE_UNAVAILABLE', '未初始化底座防腐层桥接器')
      return true
    }
    const caps = fde.hostBridge.getCapabilities()
    const persistedSpanCount = fde.store.countRuntimeTraces()
    sendJson(res, 200, {
      ...caps,
      capabilities: {
        ...caps.capabilities,
        otlpTraces: {
          ...caps.capabilities.otlpTraces,
          ingestedCount: Math.max(caps.capabilities.otlpTraces.ingestedCount, persistedSpanCount),
        },
      },
    })
    return true
  }

  // GET /api/fde/dsh/mcp-servers — protocol-first MCP server discovery (JSON file -> weak DSH fallback)
  if (method === 'GET' && pathname === '/api/fde/dsh/mcp-servers') {
    if (!fde.hostBridge) {
      sendJson(res, 200, { source: 'none', servers: [], degradedReason: 'hostBridge 未配置' })
      return true
    }
    const result = await fde.hostBridge.listMcpServers()
    sendJson(res, 200, result)
    return true
  }

  // POST /api/fde/otel/v1/traces — standard OpenTelemetry OTLP HTTP/JSON trace ingestor (persisted to SQLite)
  if (method === 'POST' && pathname === '/api/fde/otel/v1/traces') {
    if (!fde.hostBridge) {
      sendJson(res, 200, { acceptedSpans: 0 })
      return true
    }
    const body = await readJsonBody(req)
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const defaultProjectId = url.searchParams.get('projectId') ?? 'global'
    const result = fde.hostBridge.ingestOtlpTraces(body, defaultProjectId)
    if (Array.isArray(result.spans) && result.spans.length > 0) {
      fde.store.saveRuntimeTraceSpans(result.spans)
    }
    sendJson(res, 200, { ok: true, acceptedSpans: result.acceptedSpans })
    return true
  }

  // GET /api/fde/projects/:pid/traces — query persisted OTLP traces for a project
  const tracesMatch = matchRoute(pathname, '/api/fde/projects/:pid/traces')
  if (tracesMatch && method === 'GET') {
    const project = fde.store.getProject(tracesMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${tracesMatch.pid}`)
      return true
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const rawLimit = Number(url.searchParams.get('limit') ?? 60)
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, rawLimit)) : 60
    const dbRows = fde.store.listRuntimeTraces(project.id, limit)
    const dbSpans: RuntimeTraceSpan[] = dbRows.map((r) => {
      let attrs: Record<string, string | number | boolean> = {}
      try {
        attrs = JSON.parse(r.attributes_json || '{}') as Record<string, string | number | boolean>
      } catch {
        attrs = {}
      }
      return {
        traceId: r.trace_id,
        spanId: r.span_id,
        ...(r.parent_span_id ? { parentSpanId: r.parent_span_id } : {}),
        projectId: r.project_id,
        name: r.name,
        serviceName: r.service_name,
        status: r.status === 'error' ? 'error' : 'ok',
        startTimeMs: r.start_time_ms,
        durationMs: r.duration_ms,
        attributes: attrs,
      }
    })
    const seen = new Set(dbSpans.map((s) => `${s.traceId}:${s.spanId}`))
    const bridgeSpans = (fde.hostBridge ? fde.hostBridge.listTraces(project.id, limit) : []).filter(
      (s) => !seen.has(`${s.traceId}:${s.spanId}`),
    )
    const merged = [...dbSpans, ...bridgeSpans]
      .sort((a, b) => b.startTimeMs - a.startTimeMs)
      .slice(0, limit)
    sendJson(res, 200, { projectId: project.id, total: merged.length, spans: merged })
    return true
  }

  // POST /api/fde/projects/:pid/guardrails/check — 3-layer deterministic runtime guardrail engine
  const guardrailCheckMatch = matchRoute(pathname, '/api/fde/projects/:pid/guardrails/check')
  if (guardrailCheckMatch && method === 'POST') {
    if (!enforcePermission(req, res, 'eval:run')) return true
    const project = fde.store.getProject(guardrailCheckMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${guardrailCheckMatch.pid}`)
      return true
    }
    const body = await readJsonBody<
      RuntimeGuardrailCheckInput & { traceId?: string; persistAudit?: boolean }
    >(req)
    if (rejectEmpIdSpoofing(body, res)) return true

    const protectedDomains =
      body.config?.protectedDomains && body.config.protectedDomains.length > 0
        ? body.config.protectedDomains
        : collectProjectProtectedDomains(fde, project.id)

    const result = runRuntimeGuardrails({
      userInput: body.userInput,
      toolCall: body.toolCall,
      modelOutput: body.modelOutput,
      config: {
        ...body.config,
        protectedDomains,
      },
    })

    const eventIds: string[] = []
    if (body.persistAudit !== false) {
      if (result.hits.length > 0) {
        for (const hit of result.hits) {
          const ev = fde.store.recordGuardrailEvent({
            projectId: project.id,
            traceId: body.traceId ?? null,
            stage: hit.stage,
            ruleCode: hit.ruleCode,
            action: hit.action,
            redactedSummary: hit.summaryZh,
            durationMs: result.durationMs,
          })
          eventIds.push(ev.id)
        }
      } else {
        const ev = fde.store.recordGuardrailEvent({
          projectId: project.id,
          traceId: body.traceId ?? null,
          stage: body.modelOutput ? 'output' : body.toolCall ? 'tool' : 'input',
          ruleCode: 'GUARDRAIL_PASS',
          action: 'allow',
          redactedSummary: '运行态三层安全核验全部通过',
          durationMs: result.durationMs,
        })
        eventIds.push(ev.id)
      }
    }

    sendJson(res, 200, {
      projectId: project.id,
      ...result,
      eventIds,
    })
    return true
  }

  // GET /api/fde/projects/:pid/guardrails/events — query persisted guardrail audit events
  const guardrailEventsMatch = matchRoute(pathname, '/api/fde/projects/:pid/guardrails/events')
  if (guardrailEventsMatch && method === 'GET') {
    const project = fde.store.getProject(guardrailEventsMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${guardrailEventsMatch.pid}`)
      return true
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const rawLimit = Number(url.searchParams.get('limit') ?? 40)
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, rawLimit)) : 40
    const events = fde.store.listGuardrailEvents(project.id, limit)
    sendJson(res, 200, { projectId: project.id, total: events.length, events })
    return true
  }

  // POST /api/fde/projects/:pid/dsh/launch-fix-session — weak-probed DSH autonomous fix launcher with graceful degradation
  const launchFixMatch = matchRoute(pathname, '/api/fde/projects/:pid/dsh/launch-fix-session')
  if (launchFixMatch && method === 'POST') {
    if (!enforcePermission(req, res, 'project:write')) return true
    const project = fde.store.getProject(launchFixMatch.pid!)
    if (!project) {
      sendError(res, 404, 'PROJECT_NOT_FOUND', `项目不存在: ${launchFixMatch.pid}`)
      return true
    }
    const body = await readJsonBody<{ issueSummary?: string; gateLevel?: string }>(req)
    if (rejectEmpIdSpoofing(body, res)) return true
    const issueSummary = (body.issueSummary ?? '').trim()
    if (!issueSummary) {
      sendError(res, 400, 'VALIDATION_ERROR', '缺少待修复问题描述 issueSummary')
      return true
    }
    const routeDecision = selectIntranetLlmProfile(fde.store.listLlmProfiles(), 'tool_execution', {
      requireTools: true,
    })
    const protectedDomains = collectProjectProtectedDomains(fde, project.id)

    if (!fde.hostBridge) {
      sendError(res, 503, 'HOST_BRIDGE_UNAVAILABLE', '未初始化底座防腐层桥接器')
      return true
    }

    const result = await fde.hostBridge.launchAutonomousFixSession({
      projectId: project.id,
      projectSlug: project.slug,
      projectName: project.name,
      workspacePath: project.workspace_path,
      branch: project.active_branch,
      issueSummary,
      gateLevel: body.gateLevel,
      recommendedModel: routeDecision?.profile.model_name ?? null,
      protectedDomains,
    })
    sendJson(res, 200, result)
    return true
  }

  return false
}
