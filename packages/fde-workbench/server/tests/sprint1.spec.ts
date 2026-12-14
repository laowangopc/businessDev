import { mkdtempSync, existsSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  EncryptedCredentialVault,
  FdeWorkbenchStore,
  maskSecret,
} from '@deepseek-ai/dsh-fde-workbench-core'
import {
  extractJsonFromNormalizedContent,
  normalizeChatMessage,
  probeIntranetLlm,
  selectIntranetLlmProfile,
} from '@deepseek-ai/dsh-fde-workbench-llm-intranet'
import { createFdeRequestHandler } from '../src/router.ts'

const tempDirs: string[] = []
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('FDE Workbench Sprint 1', () => {
  it('encrypts credentials without plaintext on disk and masks output', () => {
    const dir = makeTempDir('fde-vault-')
    const vault = new EncryptedCredentialVault({ vaultDir: dir, preferAes: true })
    const secret = 'sk-bank-intranet-secret-987654321'
    const stored = vault.store(secret)

    expect(stored.masked).toBe('sk-b****4321')
    expect(maskSecret(secret)).toBe('sk-b****4321')
    expect(vault.resolve(stored.ref)).toBe(secret)
    expect(vault.getMasked(stored.ref)).toBe('sk-b****4321')
  })

  it('normalizes <think> tags and reasoning_content without leaking into JSON', () => {
    const msg = normalizeChatMessage({
      content: '<think>internal chain of thought</think>\n```json\n{"ok": true, "score": 98}\n```',
    })
    expect(msg.reasoningFormat).toBe('think_tag')
    expect(msg.reasoning).toBe('internal chain of thought')
    expect(extractJsonFromNormalizedContent<{ ok: boolean; score: number }>(msg.content)).toEqual({
      ok: true,
      score: 98,
    })
  })

  it('probes intranet LLM capabilities and routes tool tasks away from R1 without tool_calls', async () => {
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      if (url.endsWith('/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'deepseek-r1-32b', max_model_len: 32768 }] }), {
          status: 200,
        })
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      if (body.model === 'deepseek-r1-32b') {
        if (body.tools) {
          return new Response(
            JSON.stringify({ choices: [{ message: { content: '<think>no tools</think>OK' } }] }),
            { status: 200 },
          )
        }
        return new Response(
          JSON.stringify({ choices: [{ message: { content: '<think>plan</think>{"ok":true}' } }] }),
          { status: 200 },
        )
      }
      // fast tool model
      if (body.tools) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '',
                  tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'ping_tool', arguments: '{"value":"ok"}' } }],
                },
              },
            ],
          }),
          { status: 200 },
        )
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), { status: 200 })
    }

    const r1Caps = await probeIntranetLlm({
      baseUrl: 'http://10.0.0.8:8000/v1',
      modelName: 'deepseek-r1-32b',
      fetchImpl: mockFetch,
    })
    expect(r1Caps.reachable).toBe(true)
    expect(r1Caps.supportsTools).toBe(false)
    expect(r1Caps.reasoningFormat).toBe('think_tag')
    expect(r1Caps.maxContext).toBe(32768)
    expect(r1Caps.compactionThreshold).toBe(0.65)

    const v3Caps = await probeIntranetLlm({
      baseUrl: 'http://10.0.0.9:8000/v1',
      modelName: 'deepseek-v3',
      fetchImpl: mockFetch,
    })
    expect(v3Caps.reachable).toBe(true)
    expect(v3Caps.supportsTools).toBe(true)

    const store = new FdeWorkbenchStore(':memory:')
    const r1 = store.createLlmProfile({
      name: 'Intranet R1',
      role: 'reasoning',
      provider: 'openai_compat',
      baseUrl: 'http://10.0.0.8:8000/v1',
      modelName: 'deepseek-r1-32b',
      credentialRef: 'cred_r1',
    })
    store.updateLlmProbeResult(r1.id, r1Caps)

    const v3 = store.createLlmProfile({
      name: 'Intranet V3',
      role: 'fast_tool',
      provider: 'openai_compat',
      baseUrl: 'http://10.0.0.9:8000/v1',
      modelName: 'deepseek-v3',
      credentialRef: 'cred_v3',
    })
    store.updateLlmProbeResult(v3.id, v3Caps)

    const all = store.listLlmProfiles()
    const toolRoute = selectIntranetLlmProfile(all, 'tool_execution')
    expect(toolRoute?.profile.id).toBe(v3.id)

    const reasonRoute = selectIntranetLlmProfile(all, 'ontology_draft')
    expect(reasonRoute?.profile.id).toBe(r1.id)
    store.close()
  })

  it('serves /api/fde/* routes end-to-end (projects, branches, llm-profiles, probe)', async () => {
    const dir = makeTempDir('fde-server-')
    const store = new FdeWorkbenchStore(join(dir, 'fde.sqlite3'))
    const vault = new EncryptedCredentialVault({ vaultDir: join(dir, 'vault'), preferAes: true })
    const handler = createFdeRequestHandler({
      store,
      vault,
      workspacesRoot: join(dir, 'workspaces'),
      mode: 'fde',
      fetchImpl: async (input, init) => {
        const url = String(input)
        if (url.endsWith('/models')) {
          return new Response(JSON.stringify({ data: [{ id: 'qwen3-32b', max_model_len: 65536 }] }), { status: 200 })
        }
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        if (body.tools) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: '',
                    tool_calls: [{ id: 'c1', type: 'function', function: { name: 'ping_tool', arguments: '{"value":"ok"}' } }],
                  },
                },
              ],
            }),
            { status: 200 },
          )
        }
        return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), { status: 200 })
      },
    })

    const server = createServer((req, res) => {
      void handler(req, res)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as AddressInfo).port
    const base = `http://127.0.0.1:${port}`

    try {
      // 1. Health
      const healthRes = await fetch(`${base}/api/fde/health`)
      expect(healthRes.status).toBe(200)
      const health = (await healthRes.json()) as { ok: boolean; mode: string }
      expect(health.ok).toBe(true)
      expect(health.mode).toBe('fde')

      // 2. Create project -> scaffolds workspace & git
      const projRes = await fetch(`${base}/api/fde/projects`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug: 'retail-crm', name: '零售CRM智能体' }),
      })
      expect(projRes.status).toBe(201)
      const projJson = (await projRes.json()) as { project: { id: string; workspace_path: string } }
      expect(existsSync(join(projJson.project.workspace_path, 'spec/spec.yaml'))).toBe(true)
      expect(existsSync(join(projJson.project.workspace_path, 'skills/_shared'))).toBe(true)

      // 3. Create branch & merge
      const brRes = await fetch(`${base}/api/fde/projects/${projJson.project.id}/branches`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'feat/ontology-v1' }),
      })
      expect(brRes.status).toBe(201)

      const mergeRes = await fetch(
        `${base}/api/fde/projects/${projJson.project.id}/branches/${encodeURIComponent('feat/ontology-v1')}/merge`,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ targetBranch: 'main' }) },
      )
      expect(mergeRes.status).toBe(200)

      // 4. Create LLM profile & probe
      const llmRes = await fetch(`${base}/api/fde/llm-profiles`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Qwen3 Intranet',
          role: 'fast_tool',
          provider: 'openai_compat',
          baseUrl: 'http://10.0.0.10:8000/v1',
          modelName: 'qwen3-32b',
          apiKey: 'sk-intranet-key-123456',
        }),
      })
      expect(llmRes.status).toBe(201)
      const llmJson = (await llmRes.json()) as { profile: { id: string; masked_api_key: string } }
      expect(llmJson.profile.masked_api_key).toBe('sk-i****3456')

      const probeRes = await fetch(`${base}/api/fde/llm-profiles/${llmJson.profile.id}/probe`, {
        method: 'POST',
      })
      expect(probeRes.status).toBe(200)
      const probeJson = (await probeRes.json()) as { capabilities: { reachable: boolean; supportsTools: boolean } }
      expect(probeJson.capabilities.reachable).toBe(true)
      expect(probeJson.capabilities.supportsTools).toBe(true)
    } finally {
      server.close()
      store.close()
    }
  })
})
