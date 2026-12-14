/**
 * Which blank-session Hero the Conversation view shows. The workbench is the
 * default; using a digital employee switches the Session the reader was already
 * in to that employee's welcome, and a Session created afterwards (a new task)
 * goes back to the workbench. The choice is transient — it lives only as long
 * as the Conversation view that recorded it.
 */

import { useEffect, useSyncExternalStore } from 'react'

/** The welcome one digital employee claims the Hero for. */
export interface PlainHero {
  /** Session ids that already existed when the employee was used. */
  readonly sessionIds: ReadonlySet<string>
  /** Name of the employee being welcomed, shown as the Hero's heading. */
  readonly name: string
}

/** The claimed Hero, or `null` while the workbench is the Hero for every blank Session. */
let plain: PlainHero | null = null

const listeners = new Set<() => void>()

/** Subscribe to mode changes, for {@link usePlainHero}. */
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Notify every mounted Hero that the mode changed. */
function publish(): void {
  for (const listener of listeners) listener()
}

/**
 * Welcome one digital employee in the Sessions that exist right now.
 * @param sessionIds - ids of the Sessions that exist at request time.
 * @param name - name of the employee the reader is starting work with.
 */
export function enterPlainHero(sessionIds: readonly string[], name: string): void {
  plain = { sessionIds: new Set(sessionIds), name }
  publish()
}

/** Return every blank Session to the workbench Hero. */
export function leavePlainHero(): void {
  if (plain === null) return
  plain = null
  publish()
}

/**
 * The employee welcome the addressed blank Session shows, if any.
 * @param sessionId - the Hero's Session, absent before one is selected.
 * @returns the claim for a Session that predates the request, otherwise `null`.
 */
export function usePlainHero(sessionId: string | undefined): PlainHero | null {
  const claim = useSyncExternalStore(subscribe, () => plain)
  const active = claim !== null && (sessionId === undefined || claim.sessionIds.has(sessionId))
  // The decision lives only while the view that recorded it stays on screen:
  // opening a panel or moving to another Session unmounts this Hero, and the
  // blank Session reached afterwards shows the workbench again.
  useEffect(() => {
    if (!active) return
    return () => { leavePlainHero() }
  }, [active, sessionId])
  return active ? claim : null
}
