import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  EncryptedCredentialVault,
  FdeWorkbenchStore,
  assertSafeIntranetUrl,
  resolveSafeProjectPath,
} from '@deepseek-ai/dsh-fde-workbench-core'
import { selectIntranetLlmProfile } from '@deepseek-ai/dsh-fde-workbench-llm-intranet'
import { createFdeRequestHandler } from '../src/router.ts'

const tempDirs: string[] = []
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('FDE Workbench P0/P1 Security Hardening', () => {
  it('blocks path traversal and absolute paths in resolveSafeProjectPath', () => {
    const root = makeTempDir('fde-path-guard-')
    mkdirSync(join(root, 'spec'))
    expect(() => resolveSafeProjectPath(root, '../secret.txt', true)).toThrow()
    expect(() => resolveSafeProjectPath(root, 'C:\\Windows\\win.ini', true)).toThrow()
    expect(() => resolveSafeProjectPath(root, 'CON', true)).toThrow()
    expect(resolveSafeProjectPath(root, 'spec/new-file.yaml', true)).toContain('new-file.yaml')
  })

  it('blocks public or non-http URLs in assertSafeIntranetUrl', () => {
    expect(() => assertSafeIntranetUrl('https://evil.example.com/v1')).toThrow()
    expect(() => assertSafeIntranetUrl('file:///etc/passwd')).toThrow()
    expect(() => assertSafeIntranetUrl('http://user:pass@10.0.0.1/v1')).toThrow()
    expect(assertSafeIntranetUrl('http://10.0.0.8:8000/v1').origin).toBe('http://10.0.0.8:8000')
    expect(assertSafeIntranetUrl('http://127.0.0.1:8798').origin).toBe('http://127.0.0.1:8798')
  })

  it('never routes tool-required tasks to unprobed models or bypasses with requireTools=false', () => {
    const store = new FdeWorkbenchStore(':memory:')
    store.createLlmProfile({
      name: 'Unprobed Fast',
      role: 'fast_tool',
      provider: 'openai_compat',
      baseUrl: 'http://10.0.0.9:8000/v1',
      modelName: 'deepseek-v3',
      credentialRef: 'cred_1',
    })
    const all = store.listLlmProfiles()
    expect(selectIntranetLlmProfile(all, 'tool_execution')).toBeNull()
    expect(selectIntranetLlmProfile(all, 'tool_execution', { requireTools: false })).toBeNull()
    store.close()
  })

  it('blocks cross-project adapter access (404), empty domainId (403), and public LLM URLs (400)', async () => {
    const dir = makeTempDir('fde-sec-http-')
    const store = new FdeWorkbenchStore(join(dir, 'fde.sqlite3'))
    const vault = new EncryptedCredentialVault({ vaultDir: join(dir, 'vault'), preferAes: true })
    const handler = createFdeRequestHandler({
      store,
      vault,
      workspacesRoot: join(dir, 'workspaces'),
      mode: 'fde',
    })

    const server = createServer((req, res) => {
      void handler(req, res)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

    try {
      const pA = ((await (
        await fetch(`${base}/api/fde/projects`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ slug: 'proj-a', name: 'Project A' }),
        })
      ).json()) as { project: { id: string } }).project
      const pB = ((await (
        await fetch(`${base}/api/fde/projects`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ slug: 'proj-b', name: 'Project B' }),
        })
      ).json()) as { project: { id: string } }).project

      const connA = ((await (
        await fetch(`${base}/api/fde/projects/${pA.id}/adapters`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            adapterType: 'bomp65',
            baseUrl: 'http://10.0.0.20:8080',
            protectedDomains: ['ipc_mfg_dd'],
          }),
        })
      ).json()) as { adapter: { id: string } }).adapter

      // 1. Cross-project adapter sync -> 404
      const crossRes = await fetch(`${base}/api/fde/projects/${pB.id}/adapters/${connA.id}/sync`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'syncOntology', domainId: 'other_domain' }),
      })
      expect(crossRes.status).toBe(404)

      // 2. Empty domainId -> 403
      const emptyDomRes = await fetch(`${base}/api/fde/projects/${pA.id}/adapters/${connA.id}/sync`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'syncOntology', domainId: '   ' }),
      })
      expect(emptyDomRes.status).toBe(403)

      // 3. Public LLM baseUrl -> 400
      const evilLlmRes = await fetch(`${base}/api/fde/llm-profiles`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Evil',
          role: 'fast_tool',
          provider: 'openai_compat',
          baseUrl: 'https://evil.example.com/v1',
          modelName: 'x',
        }),
      })
      expect(evilLlmRes.status).toBe(400)
    } finally {
      server.close()
      store.close()
    }
  })
})
