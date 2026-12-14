import type { LlmCapabilities } from '@deepseek-ai/dsh-fde-workbench-core'
import { extractJsonFromNormalizedContent, normalizeChatMessage } from './compat.ts'

export interface ProbeEndpointInput {
  baseUrl: string
  modelName: string
  apiKey?: string
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '')
}

function buildHeaders(apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  }
  if (apiKey && apiKey.trim()) {
    headers.authorization = `Bearer ${apiKey.trim()}`
  }
  return headers
}

async function fetchJsonWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<{ status: number; elapsedMs: number; json: unknown; text: string }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const startedAt = Date.now()
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal })
    const text = await res.text()
    const elapsedMs = Date.now() - startedAt
    let json: unknown = null
    try {
      json = JSON.parse(text)
    } catch {
      json = null
    }
    return { status: res.status, elapsedMs, json, text }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 3-second intranet protocol probe:
 * 1) Connectivity + TTFT + reasoning format
 * 2) Native tool_calls support
 * 3) response_format: json_object
 * 4) /v1/models context window (auto-sets compactionThreshold=0.65 when <= 32K)
 */
export async function probeIntranetLlm(input: ProbeEndpointInput): Promise<LlmCapabilities> {
  const fetchImpl = input.fetchImpl ?? fetch
  const timeoutMs = input.timeoutMs ?? 3000
  const base = normalizeBaseUrl(input.baseUrl)
  const chatUrl = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`
  const modelsUrl = base.endsWith('/chat/completions')
    ? base.replace(/\/chat\/completions$/, '/models')
    : `${base}/models`
  const headers = buildHeaders(input.apiKey)

  // 1. Minimal connectivity + reasoning format probe
  let ttftMs: number | undefined
  let totalMs: number | undefined
  let reasoningFormat: LlmCapabilities['reasoningFormat'] = 'none'

  try {
    const ping = await fetchJsonWithTimeout(
      fetchImpl,
      chatUrl,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: input.modelName,
          messages: [{ role: 'user', content: 'Reply with OK.' }],
          max_tokens: 16,
          temperature: 0,
        }),
      },
      timeoutMs,
    )
    if (ping.status < 200 || ping.status >= 300) {
      return {
        reachable: false,
        supportsTools: false,
        reasoningFormat: 'none',
        jsonMode: false,
        error: `HTTP ${ping.status}: ${ping.text.slice(0, 200)}`,
      }
    }
    ttftMs = ping.elapsedMs
    totalMs = ping.elapsedMs
    const firstChoice = (ping.json as { choices?: Array<{ message?: Record<string, unknown> }> } | null)
      ?.choices?.[0]?.message
    if (firstChoice) {
      const normalized = normalizeChatMessage(firstChoice)
      reasoningFormat = normalized.reasoningFormat
    }
  } catch (err) {
    return {
      reachable: false,
      supportsTools: false,
      reasoningFormat: 'none',
      jsonMode: false,
      error: err instanceof Error ? err.message : String(err),
    }
  }

  // 2. Native tool_calls probe + 3. json_object probe + 4. /models context probe in parallel
  const [toolsRes, jsonRes, modelsRes] = await Promise.allSettled([
    fetchJsonWithTimeout(
      fetchImpl,
      chatUrl,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: input.modelName,
          messages: [{ role: 'user', content: 'Call ping_tool with value "ok".' }],
          tools: [
            {
              type: 'function',
              function: {
                name: 'ping_tool',
                description: 'Health check ping tool',
                parameters: {
                  type: 'object',
                  properties: { value: { type: 'string' } },
                  required: ['value'],
                },
              },
            },
          ],
          tool_choice: 'auto',
          max_tokens: 64,
          temperature: 0,
        }),
      },
      timeoutMs,
    ),
    fetchJsonWithTimeout(
      fetchImpl,
      chatUrl,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: input.modelName,
          messages: [{ role: 'user', content: 'Return JSON {"ok": true}' }],
          response_format: { type: 'json_object' },
          max_tokens: 32,
          temperature: 0,
        }),
      },
      timeoutMs,
    ),
    fetchJsonWithTimeout(
      fetchImpl,
      modelsUrl,
      { method: 'GET', headers },
      timeoutMs,
    ),
  ])

  let supportsTools = false
  if (toolsRes.status === 'fulfilled' && toolsRes.value.status >= 200 && toolsRes.value.status < 300) {
    const msg = (toolsRes.value.json as { choices?: Array<{ message?: Record<string, unknown> }> } | null)
      ?.choices?.[0]?.message
    if (msg) {
      const normalized = normalizeChatMessage(msg)
      supportsTools = normalized.toolCalls.length > 0
      if (reasoningFormat === 'none' && normalized.reasoningFormat !== 'none') {
        reasoningFormat = normalized.reasoningFormat
      }
    }
  }

  let jsonMode = false
  if (jsonRes.status === 'fulfilled' && jsonRes.value.status >= 200 && jsonRes.value.status < 300) {
    const msg = (jsonRes.value.json as { choices?: Array<{ message?: Record<string, unknown> }> } | null)
      ?.choices?.[0]?.message
    if (msg) {
      const normalized = normalizeChatMessage(msg)
      const parsed = extractJsonFromNormalizedContent(normalized.content)
      jsonMode = parsed !== null && typeof parsed === 'object'
    }
  }

  let maxContext: number | undefined
  if (modelsRes.status === 'fulfilled' && modelsRes.value.status >= 200 && modelsRes.value.status < 300) {
    const list = (modelsRes.value.json as { data?: Array<Record<string, unknown>> } | null)?.data
    if (Array.isArray(list)) {
      const matched = list.find((m) => m.id === input.modelName) ?? list[0]
      const rawCtx =
        matched?.max_model_len ?? matched?.context_length ?? matched?.max_context_length
      if (typeof rawCtx === 'number' && rawCtx > 0) {
        maxContext = rawCtx
      }
    }
  }

  const compactionThreshold = maxContext !== undefined && maxContext <= 32768 ? 0.65 : 0.8

  return {
    reachable: true,
    ttftMs,
    totalMs,
    supportsTools,
    reasoningFormat,
    jsonMode,
    maxContext,
    compactionThreshold,
  }
}
