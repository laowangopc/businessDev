import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { EncryptedCredentialVault, FdeWorkbenchStore } from '@deepseek-ai/dsh-fde-workbench-core'
import { buildExpertCatalogPayload, seedFdeWorkbench } from '../server/seed-fde.ts'
import { createTranslator } from '../utils/i18n.ts'
import { createSnapshotStore, defineStore } from './dsh-client-store.ts'

test('createSnapshotStore notifies listeners on state change only', () => {
  const store = createSnapshotStore({ count: 0 })
  let calls = 0
  const unsub = store.subscribe(() => {
    calls += 1
  })
  const current = store.getSnapshot()
  store.set(current)
  assert.equal(calls, 0)
  store.set({ count: 1 })
  assert.equal(calls, 1)
  assert.equal(store.getSnapshot().count, 1)
  unsub()
  store.set({ count: 2 })
  assert.equal(calls, 1)
})

test('defineStore mutates immutable snapshots cleanly across actions', () => {
  const handle = defineStore({
    init: () => ({ favorites: [] as string[] }),
    actions: {
      toggle: (draft, id: string) => {
        const idx = draft.favorites.indexOf(id)
        if (idx === -1) draft.favorites.push(id)
        else draft.favorites.splice(idx, 1)
      },
    },
  })
  const instance = handle.create()
  const before = instance.getSnapshot()
  instance.actions.toggle('emp-1')
  const after = instance.getSnapshot()
  assert.notEqual(before, after)
  assert.deepEqual(before.favorites, [])
  assert.deepEqual(after.favorites, ['emp-1'])
  instance.actions.toggle('emp-1')
  assert.deepEqual(instance.getSnapshot().favorites, [])
})

test('createTranslator interpolates named parameters', () => {
  const t = createTranslator(
    {
      zh: { greeting: '已收藏 {count} 位员工' },
      en: { greeting: 'Saved {count} employees' },
    },
    'zh',
  )
  assert.equal(t('greeting', { count: 3 }), '已收藏 3 位员工')
})

test('buildExpertCatalogPayload returns all 23 digital employees in console envelope', () => {
  const payload = buildExpertCatalogPayload()
  assert.equal(payload.code, 200)
  assert.equal(payload.data.records.length, 23)
  assert.equal(payload.data.records[0]?.name, '不良资产责任认定')
})

test('seedFdeWorkbench seeds projects, LLM profiles, and adapter idempotently', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'fde-seed-test-'))
  try {
    const store = new FdeWorkbenchStore(join(tempRoot, 'test.sqlite3'))
    const vault = new EncryptedCredentialVault({ vaultDir: join(tempRoot, 'vault') })
    const ctx = {
      store,
      vault,
      workspacesRoot: join(tempRoot, 'workspaces'),
      mode: 'dual' as const,
    }
    const first = seedFdeWorkbench(ctx, 3000)
    assert.equal(first.projectsCreated, 3)
    assert.equal(first.profilesCreated, 2)
    assert.equal(first.adaptersCreated, 1)
    assert.ok(first.primaryProjectId.startsWith('proj_'))
    assert.ok(first.primaryAdapterId?.startsWith('conn_'))

    const second = seedFdeWorkbench(ctx, 3000)
    assert.equal(second.projectsCreated, 0)
    assert.equal(second.profilesCreated, 0)
    assert.equal(second.adaptersCreated, 0)
    assert.equal(second.primaryProjectId, first.primaryProjectId)
    store.close()
  } finally {
    rmSync(tempRoot, { recursive: true, force: true })
  }
})
