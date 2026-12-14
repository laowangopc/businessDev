/**
 * The digital-employee catalog the panels read.
 *
 * Records come from the ontology console's expert API. One module owns the read
 * and the snapshot, because the recency and favourite lists are stored as expert
 * ids: every panel that turns an id back into a card must read the same source.
 *
 * The id is also what a conversation is started under. The host registers one
 * Agent preset per expert at startup (`expert-<id>`, see the web bundle's expert
 * sync), and that preset is what loads the expert's own skill set.
 */

import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'

/** Console origin serving the expert catalog (same-origin Express API). */
const API_BASE = ''

/** One employee of `GET /api/experts`. */
interface ExpertRow {
  expertId: string
  expertCode?: string
  name?: string
  expertType?: string
  description?: string
  persona?: string
  status?: string
  version?: string
  department?: string
  owner?: string
  updatedAt?: string
  skills?: readonly { skillId?: string }[]
}

/** Envelope every console endpoint answers with. */
interface ConsoleResponse<Data> {
  code?: number
  message?: string
  data?: Data
}

/** One digital employee as the library, the dialog, and the apps panel show it. */
export interface ExpertCard {
  /** Expert identity; also the suffix of the Agent preset a conversation runs under. */
  id: string
  code: string
  name: string
  /** Category shown as the card's type tag and offered as a filter chip. */
  category: string
  summary: string
  persona: string
  status: string
  version: string
  department: string
  owner: string
  updatedAt: string
  /** Skill slugs the expert is configured with, in execution order. */
  skills: readonly string[]
}

/** Catalog snapshot the panels render. */
export interface ExpertCatalogState {
  phase: 'loading' | 'ready' | 'failed'
  experts: readonly ExpertCard[]
  /** Failure text of the last read; empty while the read is current. */
  error: string
}

/** The one catalog an assembly point owns. */
export interface ExpertCatalog {
  readonly store: SnapshotStore<ExpertCatalogState>
  /** Read the console and publish the result; a failure keeps the last list. */
  load: () => Promise<void>
}

/** Read the catalog once. */
async function fetchExperts(): Promise<readonly ExpertCard[]> {
  const response = await fetch(`${API_BASE}/api/experts?limit=200`)
  if (!response.ok) throw new Error(`专家列表请求失败（HTTP ${response.status}）`)
  const body = await response.json() as ConsoleResponse<{ records?: readonly ExpertRow[] }>
  if (body.code !== 200) throw new Error(body.message ?? '专家列表请求失败')
  const rows = (body.data?.records ?? []).map(row => ({
    id: row.expertId,
    code: row.expertCode ?? '',
    name: row.name ?? row.expertId,
    category: row.expertType ?? '',
    summary: row.description ?? '',
    persona: row.persona ?? '',
    status: row.status ?? '',
    version: row.version ?? '',
    department: row.department ?? '',
    owner: row.owner ?? '',
    updatedAt: row.updatedAt ?? '',
    skills: (row.skills ?? []).flatMap(skill => skill.skillId ?? []),
  }))
  return rows
}

/**
 * Create the catalog reading and snapshot.
 * @returns the catalog the assembly point hands to every panel seat.
 */
export function createExpertCatalog(): ExpertCatalog {
  const store = createSnapshotStore<ExpertCatalogState>({ phase: 'loading', experts: [], error: '' })
  return {
    store,
    load: async () => {
      const current = store.getSnapshot()
      if (current.phase !== 'ready') store.set({ phase: 'loading', experts: current.experts, error: '' })
      try {
        const experts = await fetchExperts()
        store.set({ phase: 'ready', experts, error: '' })
      } catch (error: unknown) {
        store.set({
          phase: 'failed',
          experts: store.getSnapshot().experts,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    },
  }
}