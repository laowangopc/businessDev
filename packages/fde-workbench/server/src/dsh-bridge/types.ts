export type HostDeploymentMode = 'dsh_plugin' | 'standalone_escape_hatch'

export interface CapabilityCheckItem {
  name: string
  ok: boolean
  detail: string
}

export interface HostCapabilitiesReport {
  bridgeVersion: 'v1'
  deploymentMode: HostDeploymentMode
  dshVersion: string | null
  dataDir: string
  dshHome: string
  dataDirIsolatedFromDshHome: boolean
  overlayPatchPath: string
  coreContracts: {
    webServer: boolean
    dataVolume: boolean
  }
  capabilities: {
    autonomousSession: {
      available: boolean
      mode: 'dsh_bridge' | 'degraded_prompt_copy'
      reason?: string
    }
    mcpRegistry: {
      available: boolean
      mode: 'mcp_config_file' | 'dsh_bridge' | 'unavailable'
      serverCount: number
      reason?: string
    }
    otlpTraces: {
      available: boolean
      protocol: 'otlp/http-json'
      endpoint: string
      ingestedCount: number
    }
    feedbackStream: {
      available: boolean
      mode: 'dsh_bridge' | 'manual_diff'
      reason?: string
    }
  }
  degradedReasons: string[]
  upgradeReadiness: {
    status: 'ready' | 'degraded'
    checks: CapabilityCheckItem[]
  }
  probedAt: string
}

export interface McpServerDescriptor {
  id: string
  name: string
  transport: 'stdio' | 'http' | 'sse' | 'unknown'
  endpointOrCommand: string
  status: 'connected' | 'configured' | 'degraded'
  toolCount?: number
  source: 'mcp_config_file' | 'dsh_bridge'
}

export interface McpDiscoveryResult {
  source: 'mcp_config_file' | 'dsh_bridge' | 'none'
  servers: McpServerDescriptor[]
  degradedReason?: string
}

export interface LaunchFixSessionRequest {
  projectId: string
  projectSlug: string
  projectName: string
  workspacePath: string
  branch: string
  issueSummary: string
  gateLevel?: string
  recommendedModel?: string | null
  protectedDomains?: string[]
}

export interface LaunchFixSessionResult {
  ok: boolean
  mode: 'dsh_bridge' | 'degraded_prompt_copy'
  sessionId?: string
  workspacePath: string
  branch: string
  recommendedModel: string | null
  fixPrompt: string
  degradedReason?: string
}

export interface RuntimeTraceSpan {
  traceId: string
  spanId: string
  parentSpanId?: string
  projectId: string
  name: string
  serviceName: string
  status: 'ok' | 'error'
  startTimeMs: number
  durationMs: number
  attributes: Record<string, string | number | boolean>
}

export interface DshFeedbackEvent {
  projectId?: string
  traceId?: string
  sessionId?: string
  messageId?: string
  skillSlug?: string
  rating?: 'down' | 'up' | 'negative' | 'positive'
  reason?: string
  question?: string
  aiOutput?: string
  expectedCorrection?: string
  reviewerId?: string
}

export interface IFdeHostBridge {
  getCapabilities(): HostCapabilitiesReport
  listMcpServers(): Promise<McpDiscoveryResult>
  launchAutonomousFixSession(req: LaunchFixSessionRequest): Promise<LaunchFixSessionResult>
  ingestOtlpTraces(
    payload: unknown,
    defaultProjectId?: string,
  ): { acceptedSpans: number; spans?: RuntimeTraceSpan[] }
  listTraces(projectId?: string, limit?: number): RuntimeTraceSpan[]
  subscribeMessageFeedback?(onFeedback: (event: DshFeedbackEvent) => void): () => void
}
