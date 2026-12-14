/**
 * The Smart Secretary seats' shared library state: which employees a reader
 * saved, and which ones they used most recently. Persisted so a panel switch or
 * a reload keeps both lists.
 */

import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-store'

/** How many recent employees a workspace keeps. */
export const RECENT_LIMIT = 8

/** Persisted library state shared by the employee, dashboard, and apps panels. */
export type LibraryState = {
  /** Saved employee ids, in the order they were saved. */
  favorites: string[]
  /** Recently used employee ids, most recent first. */
  recent: string[]
}

/** Writes the panels may perform on the library. */
export type LibraryActions = {
  toggleFavorite: (draft: LibraryState, id: string) => void
  rememberRecent: (draft: LibraryState, id: string) => void
}

/** The library store handle the assembly point constructs its one instance from. */
export type LibraryStoreHandle = EngineStoreHandle<LibraryState, LibraryActions>

/**
 * Create the library store handle.
 * @returns the store handle (spec + type + identity + factory in one).
 */
export function createLibraryStore(): LibraryStoreHandle {
  return defineStore({
    init: (): LibraryState => ({ favorites: [], recent: [] }),
    persist: 'dsh.smart-secretary.library.v1',
    actions: {
      toggleFavorite: (d, id: string) => {
        const at = d.favorites.indexOf(id)
        if (at === -1) d.favorites.push(id)
        else d.favorites.splice(at, 1)
      },
      rememberRecent: (d, id: string) => {
        d.recent = [id, ...d.recent.filter(entry => entry !== id)].slice(0, RECENT_LIMIT)
      },
    },
  })
}