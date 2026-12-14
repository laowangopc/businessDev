import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import {
  EncryptedCredentialVault,
  FdeWorkbenchStore,
  assertSafeIntranetUrl,
  checkoutGitBranch,
  createGitBranch,
  ensureGitRepo,
  initFdeWorkspace,
  listGitBranches,
  mergeGitBranch,
  resolveSafeProjectPath,
  resolveWorkbenchMode,
} from './index.ts'

describe('packages/fde-workbench/core', () => {
  it('persists all 5 SQLite core tables (projects, llm_profiles, platform_connections, gate_runs, staging_diffs)', () => {
    const store = new FdeWorkbenchStore(':memory:')
    try {
      const proj = store.createProject({
        slug: 'unit-bank-agent',
        name: '单元测试银行智能体',
        workspacePath: '/tmp/unit-bank-agent',
      })
      assert.equal(proj.slug, 'unit-bank-agent')
      assert.equal(proj.active_branch, 'main')

      const llm = store.createLlmProfile({
        name: 'DeepSeek-V3',
        role: 'fast_tool',
        provider: 'deepseek',
        baseUrl: 'http://127.0.0.1:8000/v1',
        modelName: 'deepseek-chat',
        credentialRef: 'vault:abc',
      })
      const probed = store.updateLlmProbeResult(llm.id, {
        reachable: true,
        ttftMs: 120,
        supportsTools: true,
        reasoningFormat: 'none',
        jsonMode: true,
        maxContext: 65536,
      })
      assert.ok(probed?.capabilities_json?.includes('"supportsTools":true'))

      const conn = store.createPlatformConnection({
        projectId: proj.id,
        adapterType: 'bomp65',
        baseUrl: 'http://127.0.0.1:8080',
        protectedDomains: ['ipc_mfg_dd'],
      })
      assert.equal(store.getPlatformConnectionForProject(proj.id, conn.id)?.id, conn.id)

      const gate = store.recordGateRun({
        projectId: proj.id,
        branchName: 'main',
        gateLevel: 'L1',
        passed: true,
        summary: { score: 98 },
        reportPath: '/tmp/report.json',
      })
      assert.equal(gate.passed, 1)
      assert.equal(store.listGateRuns(proj.id, 'L1').length, 1)

      const diff = store.createStagingDiff({
        projectId: proj.id,
        agentSlug: 'unit-agent',
        originalDraft: { aum: 200 },
        humanEdited: { aum: 300 },
        diffSummary: '取数不准：修正 AUM 门槛',
      })
      assert.equal(diff.status, 'pending')
      const updated = store.updateStagingDiffStatus(diff.id, {
        status: 'extracted',
        extractedRuleId: 'TR-001',
      })
      assert.equal(updated?.status, 'extracted')
      assert.equal(updated?.extracted_rule_id, 'TR-001')
    } finally {
      store.close()
    }
  })

  it('encrypts credentials without plaintext leakage and returns masked values', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fde-vault-test-'))
    try {
      const vault = new EncryptedCredentialVault({ vaultDir: dir })
      const secret = 'sk-intranet-super-secret-987654321'
      const { ref, masked } = vault.store(secret)

      assert.ok(!masked.includes('super-secret'))
      assert.equal(vault.resolve(ref), secret)
      assert.equal(vault.getMasked(ref), masked)

      const rawDisk = readFileSync(join(dir, 'credentials.enc.json'), 'utf8')
      assert.ok(!rawDisk.includes(secret), 'vault file on disk must never contain plaintext secret')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('scaffolds standard FDE workspace directories and manages Git branches safely', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fde-ws-test-'))
    try {
      const scaffold = initFdeWorkspace(dir, { slug: 'demo-proj', name: 'Demo Project' })
      for (const rel of [
        'spec',
        'data-profile',
        'ontology',
        'skills/_shared',
        'agents',
        'adapters',
        'evals',
      ]) {
        assert.ok(existsSync(join(dir, rel)), `expected directory ${rel} to exist`)
      }
      assert.ok(scaffold.createdDirs.length > 0)

      const git = ensureGitRepo(dir)
      assert.equal(git.currentBranch, 'main')

      createGitBranch(dir, 'feat/ontology-v2')
      const branches = listGitBranches(dir)
      assert.ok(branches.some((b) => b.name === 'feat/ontology-v2' && b.current))

      checkoutGitBranch(dir, 'main')
      const merged = mergeGitBranch(dir, 'feat/ontology-v2', 'main')
      assert.equal(merged.merged, true)

      assert.throws(() => checkoutGitBranch(dir, '--orphan-evil'), /非法分支名/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('enforces DSH_WORKBENCH_MODE resolution, intranet URL guard, and path traversal guard', () => {
    assert.equal(resolveWorkbenchMode({ DSH_WORKBENCH_MODE: 'fde' }), 'fde')
    assert.equal(resolveWorkbenchMode({ DSH_WORKBENCH_MODE: 'secretary' }), 'secretary')
    assert.equal(resolveWorkbenchMode({ DSH_WORKBENCH_MODE: 'dual' }), 'dual')
    assert.equal(resolveWorkbenchMode({}), 'dual')

    assert.doesNotThrow(() => assertSafeIntranetUrl('http://127.0.0.1:8798/api/health'))
    assert.throws(() => assertSafeIntranetUrl('http://169.254.169.254/latest/meta-data/'))
    assert.throws(() => assertSafeIntranetUrl('file:///etc/passwd'))

    const root = realpathSync(mkdtempSync(join(tmpdir(), 'fde-safe-root-')))
    try {
      mkdirSync(join(root, 'spec'), { recursive: true })
      writeFileSync(join(root, 'spec', 'spec.yaml'), 'project: test\n', 'utf8')
      assert.equal(resolveSafeProjectPath(root, 'spec/spec.yaml'), join(root, 'spec', 'spec.yaml'))
      assert.equal(resolveSafeProjectPath(root, 'spec/new-file.yaml', true), join(root, 'spec', 'new-file.yaml'))
      assert.throws(() => resolveSafeProjectPath(root, '../../etc/passwd'))
      assert.throws(() => resolveSafeProjectPath(root, '/etc/passwd'))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
