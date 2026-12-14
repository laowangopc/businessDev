export interface SnapshotStore<T> {
  getSnapshot: () => T
  subscribe: (listener: () => void) => () => void
  set: (next: T) => void
}

export function createSnapshotStore<T>(initial: T): SnapshotStore<T> {
  let state = initial
  const listeners = new Set<() => void>()

  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    set: (next: T) => {
      if (Object.is(state, next)) return
      state = next
      for (const listener of listeners) {
        listener()
      }
    },
  }
}

type ActionFn<State> = (draft: State, ...args: never[]) => void

type BoundActions<State, Actions extends Record<string, ActionFn<State>>> = {
  [K in keyof Actions]: Actions[K] extends (draft: State, ...args: infer Args) => void
    ? (...args: Args) => void
    : never
}

export interface EngineStoreInstance<State, Actions extends Record<string, ActionFn<State>>> {
  getSnapshot: () => State
  subscribe: (listener: () => void) => () => void
  actions: BoundActions<State, Actions>
}

export interface EngineStoreHandle<State, Actions extends Record<string, ActionFn<State>>> {
  create: () => EngineStoreInstance<State, Actions>
}

function readPersisted<State>(key: string | undefined, fallback: State): State {
  if (!key || typeof globalThis.localStorage === 'undefined') return fallback
  try {
    const raw = globalThis.localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object') {
      return { ...fallback, ...(parsed as Partial<State>) }
    }
    return fallback
  } catch {
    return fallback
  }
}

function writePersisted<State>(key: string | undefined, state: State): void {
  if (!key || typeof globalThis.localStorage === 'undefined') return
  try {
    globalThis.localStorage.setItem(key, JSON.stringify(state))
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function cloneState<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value)
  }
  return JSON.parse(JSON.stringify(value)) as T
}

export function defineStore<
  State extends Record<string, unknown>,
  Actions extends Record<string, (draft: State, ...args: never[]) => void>,
>(config: {
  init: () => State
  persist?: string
  actions: Actions
}): EngineStoreHandle<State, Actions> {
  return {
    create: (): EngineStoreInstance<State, Actions> => {
      let state: State = readPersisted(config.persist, config.init())
      const listeners = new Set<() => void>()

      const emit = () => {
        writePersisted(config.persist, state)
        for (const listener of listeners) {
          listener()
        }
      }

      const bound = {} as Record<string, (...args: unknown[]) => void>
      for (const [name, fn] of Object.entries(config.actions)) {
        bound[name] = (...args: unknown[]) => {
          const draft = cloneState(state)
          ;(fn as (d: State, ...a: unknown[]) => void)(draft, ...args)
          state = draft
          emit()
        }
      }

      return {
        getSnapshot: () => state,
        subscribe: (listener: () => void) => {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
        actions: bound as BoundActions<State, Actions>,
      }
    },
  }
}
