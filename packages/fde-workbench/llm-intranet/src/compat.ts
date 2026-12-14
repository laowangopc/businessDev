export interface NormalizedMessage {
  content: string
  reasoning: string | null
  reasoningFormat: 'reasoning_content' | 'think_tag' | 'none'
  toolCalls: Array<{
    id?: string
    name: string
    arguments: string
  }>
}

interface RawChatMessage {
  content?: string | null
  reasoning_content?: string | null
  reasoning?: string | null
  tool_calls?: Array<{
    id?: string
    type?: string
    function?: { name?: string; arguments?: string }
  }>
}

const THINK_BLOCK_RE = /<think>([\s\S]*?)<\/think>/gi

/**
 * Normalize reasoning fields across vLLM / SGLang / MindIE / DeepSeek APIs.
 * Ensures `<think>` blocks never leak into structured JSON parsing or business output.
 */
export function normalizeChatMessage(raw: RawChatMessage): NormalizedMessage {
  const rawContent = typeof raw.content === 'string' ? raw.content : ''
  const explicitReasoning =
    typeof raw.reasoning_content === 'string' && raw.reasoning_content.trim()
      ? raw.reasoning_content.trim()
      : typeof raw.reasoning === 'string' && raw.reasoning.trim()
        ? raw.reasoning.trim()
        : null

  let reasoning: string | null = explicitReasoning
  let reasoningFormat: 'reasoning_content' | 'think_tag' | 'none' = explicitReasoning
    ? 'reasoning_content'
    : 'none'

  let cleanedContent = rawContent
  const thinkMatches: string[] = []
  cleanedContent = cleanedContent.replace(THINK_BLOCK_RE, (_full, inner: string) => {
    if (inner.trim()) thinkMatches.push(inner.trim())
    return ''
  })

  if (thinkMatches.length > 0) {
    reasoning = reasoning ? `${reasoning}\n${thinkMatches.join('\n')}` : thinkMatches.join('\n')
    if (reasoningFormat === 'none') reasoningFormat = 'think_tag'
  }

  const toolCalls = Array.isArray(raw.tool_calls)
    ? raw.tool_calls
        .filter((tc) => tc?.function?.name)
        .map((tc) => ({
          ...(tc.id !== undefined ? { id: tc.id } : {}),
          name: tc.function!.name!,
          arguments: tc.function!.arguments ?? '{}',
        }))
    : []

  return {
    content: cleanedContent.trim(),
    reasoning,
    reasoningFormat,
    toolCalls,
  }
}

export function extractJsonFromNormalizedContent<T = unknown>(content: string): T | null {
  const trimmed = content.trim()
  if (!trimmed) return null
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed)
  const candidate = fenceMatch ? fenceMatch[1]!.trim() : trimmed
  try {
    return JSON.parse(candidate) as T
  } catch {
    return null
  }
}
