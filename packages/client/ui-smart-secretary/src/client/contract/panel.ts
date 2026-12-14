/**
 * The shared surface of every Smart Secretary panel: the panel ids the sidebar
 * selects, and the business face the assembly point injects into each page.
 */

import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
// Type-only: pulls the Session identity merge that brands `SessionIdOf`.
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type { InjectFace, PropsLocale, PropsRuntime, SessionIdOf } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { NplVerdict } from '../demo-data.ts'
import type { ExpertCard, ExpertCatalogState } from '../experts/expert-catalog.ts'
import type { LibraryState } from './library-store.ts'
import type { NplState } from './npl-store.ts'

/** Panel identities shared by the sidebar entries and the main panels they open. */
export const PANEL_IDS = {
  experts: 'secretary.experts' as MainPanelId,
  dashboard: 'secretary.dashboard' as MainPanelId,
  apps: 'secretary.apps' as MainPanelId,
  /** Case pool of the accountability-determination employee; opened from its card, no sidebar entry. */
  npl: 'secretary.experts.npl' as MainPanelId,
  /** Determination report of one case; opened from a case row, no sidebar entry. */
  nplReport: 'secretary.experts.npl.report' as MainPanelId,
} as const

/**
 * Live library view for the seats that read the shared recency and favourite
 * lists. It rides the business face rather than a store seat because the Hero
 * is a `session-maybe` occupant: it renders before a blank Session has an id,
 * and a scoped store seat cannot resolve without one. The assembly point owns
 * the single instance and hands it over from here.
 */
export interface LibraryFace {
  /** Current favourites and recency, a stable reference until the next write. */
  useLibrary: () => LibraryState
  /** Add or remove one employee from the favourites. */
  toggleFavorite: (id: string) => void
  /** Record one employee as recently used. */
  rememberRecent: (id: string) => void
}

/** Live pool view for the case table and the report it opens. */
export interface NplFace {
  /** Current filters and selected case, a stable reference until the next write. */
  useNpl: () => NplState
  /** Apply the three filters at once. */
  applyFilters: (keyword: string, verdict: NplVerdict | '', stage: string) => void
  /** Clear every filter. */
  resetFilters: () => void
  /** Remember which case report is open. */
  selectCase: (code: string) => void
  /** Mark one case as determined, so the pool stops offering a run on it. */
  markDetermined: (code: string) => void
}

/** Live digital-employee catalog read from the ontology console. */
export interface ExpertFace {
  /** Current catalog snapshot, a stable reference until the next read. */
  useExperts: () => ExpertCatalogState
  /** Re-read the console. */
  reload: () => void
  /**
   * Start a conversation under one expert's Agent preset, so the Session loads
   * that expert's persona and its own skill set.
   */
  useExpert: (expert: ExpertCard) => void
  /**
   * Drop the employee the given Session runs under, putting it back on the
   * deployment's default mode. The library is the only way into an employee, so
   * this is the only way back out.
   */
  removeExpert: (sessionId: SessionIdOf) => void
  /**
   * The expert the given Session runs under, when its Agent preset is one. The
   * composer's employee tag names the person; the mode chip stays a mode.
   */
  useActiveExpert: (sessionId: string | undefined) => ExpertCard | undefined
}

/** Business face the assembly point injects into every panel page and the Hero. */
export interface PanelFace {
  /** Leave the panel and return to the native Session view. */
  openConversation: () => void
  /** Switch to another Smart Secretary panel. */
  openPanel: (id: MainPanelId) => void
  /**
   * Use a digital employee: the Session the reader lands in greets that
   * employee by name instead of showing the workbench, while a Session created
   * afterwards (a new task) shows the workbench again.
   */
  enterPlainHero: (name: string) => void
  /** The shared library the panels and the Hero both read and write. */
  library: LibraryFace
  /** The shared determination pool the case table and the report both read. */
  pool: NplFace
  /** The console-backed digital-employee catalog. */
  experts: ExpertFace
}

/** Props shared by every panel page: the framework seat, `t`, and the panel face. */
export type PanelProps<P extends object = object> =
  PropsRuntime<'main'> & PropsLocale<'smartSecretary'> & InjectFace<PanelFace> & P