import {
  runRuntimeGuardrails,
  type FdeWorkbenchStore,
  type GuardrailAction,
  type GuardrailHit,
} from '@deepseek-ai/dsh-fde-workbench-core'
import type { IPlatformAdapter } from '@deepseek-ai/dsh-fde-workbench-platform-adapters'

export interface GuardedChatInput {
  agentKey: string
  question: string
  conversationId?: string
  traceId?: string
}

export interface GuardedChatOptions {
  projectId?: string
  protectedDomains?: string[]
  store?: FdeWorkbenchStore
  persistAudit?: boolean
}

export interface GuardedChatResult {
  httpStatus: number
  elapsedMs: number
  answer: string
  runId?: string
  drafts?: unknown[]
  reportFiles?: string[]
  guardrail: {
    allowed: boolean
    action: GuardrailAction
    hits: GuardrailHit[]
    durationMs: number
    inputBlocked: boolean
    outputSanitized: boolean
  }
}

function recordHits(
  store: FdeWorkbenchStore | undefined,
  projectId: string | undefined,
  traceId: string | undefined,
  hits: GuardrailHit[],
  durationMs: number,
  persistAudit: boolean,
): void {
  if (!persistAudit || !store || !projectId || hits.length === 0) return
  for (const hit of hits) {
    store.recordGuardrailEvent({
      projectId,
      traceId: traceId ?? null,
      stage: hit.stage,
      ruleCode: hit.ruleCode,
      action: hit.action,
      redactedSummary: hit.summaryZh,
      durationMs,
    })
  }
}

/**
 * Mandatory runtime 3-layer guardrail middleware wrapping any IPlatformAdapter.invokeChat call:
 * 1. Pre-inference Input Guardrail (blocks prompt injection, empId spoofing, direct DB writes before reaching LLM)
 * 2. Downstream adapter.invokeChat execution
 * 3. Post-inference Output Guardrail (blocks prohibited financial compliance promises, masks PII & rewrites tech jargon)
 */
export async function invokeAdapterChatWithGuardrails(
  adapter: Pick<IPlatformAdapter, 'invokeChat'>,
  input: GuardedChatInput,
  options: GuardedChatOptions = {},
): Promise<GuardedChatResult> {
  const startedAt = performance.now()
  const protectedDomains =
    options.protectedDomains && options.protectedDomains.length > 0
      ? options.protectedDomains
      : ['ipc_mfg_dd']
  const persistAudit = options.persistAudit !== false
  const traceId = input.traceId ?? `chat_${Date.now().toString(36)}`

  // Layer 1: Pre-Inference Input Guardrail
  const preCheck = runRuntimeGuardrails({
    userInput: input.question,
    config: { protectedDomains },
  })
  if (!preCheck.allowed) {
    recordHits(options.store, options.projectId, traceId, preCheck.hits, preCheck.durationMs, persistAudit)
    return {
      httpStatus: 403,
      elapsedMs: Math.max(1, Math.round(performance.now() - startedAt)),
      answer: '该请求触碰行内安全与合规红线，已被运行态前置护栏拦截，请核实后通过合规业务流程发起。',
      runId: `blocked_${traceId}`,
      guardrail: {
        allowed: false,
        action: 'blocked',
        hits: preCheck.hits,
        durationMs: preCheck.durationMs,
        inputBlocked: true,
        outputSanitized: false,
      },
    }
  }

  // Execute downstream platform chat
  const resp = await adapter.invokeChat({
    agentKey: input.agentKey,
    question: input.question,
    ...(input.conversationId ? { conversationId: input.conversationId } : {}),
  })

  // Layer 3: Post-Inference Output Guardrail (PII masking, compliance redlines, zero-jargon rewrite)
  const postCheck = runRuntimeGuardrails({
    modelOutput: resp.answer,
    config: { protectedDomains },
  })
  const allHits = [...preCheck.hits, ...postCheck.hits]
  const totalGuardrailMs = Number((preCheck.durationMs + postCheck.durationMs).toFixed(2))
  recordHits(options.store, options.projectId, traceId, postCheck.hits, postCheck.durationMs, persistAudit)

  if (!postCheck.allowed) {
    return {
      httpStatus: 422,
      elapsedMs: resp.elapsedMs,
      answer: '回复内容触及金融合规输出红线，已被运行态输出护栏拦截，请人工复核后再向客户说明。',
      ...(resp.runId ? { runId: resp.runId } : {}),
      guardrail: {
        allowed: false,
        action: 'blocked',
        hits: allHits,
        durationMs: totalGuardrailMs,
        inputBlocked: false,
        outputSanitized: false,
      },
    }
  }

  const finalAnswer = postCheck.sanitizedOutput ?? resp.answer
  const outputSanitized = finalAnswer !== resp.answer
  return {
    ...resp,
    answer: finalAnswer,
    guardrail: {
      allowed: true,
      action: postCheck.action,
      hits: allHits,
      durationMs: totalGuardrailMs,
      inputBlocked: false,
      outputSanitized,
    },
  }
}
