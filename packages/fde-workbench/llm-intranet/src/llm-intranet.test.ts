import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { FdeLlmProfileRecord } from '@deepseek-ai/dsh-fde-workbench-core'
import { normalizeChatMessage, probeIntranetLlm, selectIntranetLlmProfile } from './index.ts'

describe('packages/fde-workbench/llm-intranet', () => {
  it('normalizes both reasoning_content and <think> tags from private R1/vLLM responses', () => {
    const r1Native = normalizeChatMessage({
      content: '最终结论：命中 VIP 客群',
      reasoning_content: '先核对 30 日 AUM 与交易笔数',
    })
    assert.equal(r1Native.reasoningFormat, 'reasoning_content')
    assert.equal(r1Native.reasoning, '先核对 30 日 AUM 与交易笔数')
    assert.equal(r1Native.content, '最终结论：命中 VIP 客群')

    const thinkTagged = normalizeChatMessage({
      content: '<think>逐步推导规则阈值</think>{"ok": true}',
    })
    assert.equal(thinkTagged.reasoningFormat, 'think_tag')
    assert.equal(thinkTagged.reasoning, '逐步推导规则阈值')
    assert.equal(thinkTagged.content, '{"ok": true}')
  })

  it('probes intranet endpoints for TTFT, tool_calls, json_object, and <=32K compaction threshold', async () => {
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      if (url.endsWith('/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'qwen-32b', max_model_len: 32768 }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as { tools?: unknown[]; response_format?: unknown }
      if (body.tools) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    { id: 'call_1', type: 'function', function: { name: 'ping_tool', arguments: '{"value":"ok"}' } },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      if (body.response_format) {
        return new Response(
          JSON.stringify({ choices: [{ message: { role: 'assistant', content: '{"ok": true}' } }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'OK' } }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    const caps = await probeIntranetLlm({
      baseUrl: 'http://127.0.0.1:8000/v1',
      modelName: 'qwen-32b',
      apiKey: 'sk-test',
      fetchImpl: mockFetch,
    })
    assert.equal(caps.reachable, true)
    assert.equal(caps.supportsTools, true)
    assert.equal(caps.jsonMode, true)
    assert.equal(caps.maxContext, 32768)
    assert.equal(caps.compactionThreshold, 0.65)
  })

  it('routes tool_execution away from supportsTools=false R1 and routes interview_spec to Reasoning slot', () => {
    const now = new Date().toISOString()
    const profiles: FdeLlmProfileRecord[] = [
      {
        id: 'llm_r1',
        name: 'DeepSeek-R1-70B',
        role: 'reasoning',
        provider: 'deepseek',
        base_url: 'http://127.0.0.1:8001/v1',
        model_name: 'deepseek-reasoner',
        credential_ref: 'vault:r1',
        capabilities_json: JSON.stringify({
          reachable: true,
          supportsTools: false,
          reasoningFormat: 'reasoning_content',
          jsonMode: true,
          maxContext: 65536,
          compactionThreshold: 0.75,
        }),
        last_probed_at: now,
        updated_at: now,
      },
      {
        id: 'llm_v3',
        name: 'DeepSeek-V3',
        role: 'fast_tool',
        provider: 'deepseek',
        base_url: 'http://127.0.0.1:8002/v1',
        model_name: 'deepseek-chat',
        credential_ref: 'vault:v3',
        capabilities_json: JSON.stringify({
          reachable: true,
          supportsTools: true,
          reasoningFormat: 'none',
          jsonMode: true,
          maxContext: 65536,
          compactionThreshold: 0.8,
        }),
        last_probed_at: now,
        updated_at: now,
      },
    ]

    const toolDecision = selectIntranetLlmProfile(profiles, 'tool_execution')
    assert.equal(toolDecision?.profile.id, 'llm_v3')
    assert.equal(toolDecision?.slot, 'fast_tool')

    const reasonDecision = selectIntranetLlmProfile(profiles, 'interview_spec')
    assert.equal(reasonDecision?.profile.id, 'llm_r1')
    assert.equal(reasonDecision?.slot, 'reasoning')

    // If ONLY supportsTools=false R1 exists, tool_execution must return null (strict guard)
    const blockedDecision = selectIntranetLlmProfile([profiles[0]!], 'tool_execution')
    assert.equal(blockedDecision, null)
  })
})
