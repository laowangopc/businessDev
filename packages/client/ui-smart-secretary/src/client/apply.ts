/**
 * Assembly point of the Smart Secretary browser plugin: it installs the
 * dictionary, constructs the one library store the panels share, contributes
 * each panel's main seat together with the sidebar entry that opens it, claims
 * the sidebar's top-left identity for this product, and fills the blank-session
 * Hero with the workbench. The native Conversation view keeps its own chrome:
 * only the Hero's content cell is occupied.
 */

import { useSyncExternalStore, type ReactNode } from 'react'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: pulls the ctx.remote merge, which carries the expert-preset RPC.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: pulls the Session identity merge that brands `SessionIdOf`.
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
// Type-only: pulls the Workspace UI navigation service merge (ctx.uiWorkspace).
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { PropsRuntime, SessionIdOf } from '@deepseek-ai/dsh-client-ui-slots/client'
import { AppsPage } from './apps/AppsPage.tsx'
import { SmartSecretaryBrandMark, SmartSecretaryBrandName } from './Brand.tsx'
import { createLibraryStore } from './contract/library-store.ts'
import { createNplStore } from './contract/npl-store.ts'
import { PANEL_IDS, type PanelFace, type PanelProps } from './contract/panel.ts'
import { DashboardPage } from './dashboard/DashboardPage.tsx'
import { createExpertCatalog, type ExpertCard } from './experts/expert-catalog.ts'
import { ExpertsPage } from './experts/ExpertsPage.tsx'
import { ExpertSeat } from './experts/ExpertSeat.tsx'
import { NplReportPage } from './experts/NplReportPage.tsx'
import { NplResponsibilityPage } from './experts/NplResponsibilityPage.tsx'
import { WorkbenchHero } from './hero/WorkbenchHero.tsx'
import { enterPlainHero, leavePlainHero } from './hero-mode.ts'
import { NS, en, zh, type SmartSecretaryKey } from './locales.ts'
import { AppsPanelIcon, DashboardPanelIcon, ExpertsPanelIcon } from './panel-icons.tsx'

/** Services required by the panel seats, the sidebar entries, and the Hero occupant. */
export const inject = [
  'slots', 'layout', 'locale', 'sessions', 'uiWorkspace', 'remote', 'remote.agentPresets',
]

/**
 * Prefix the host's expert sync gives every employee's Agent preset; the id
 * after it is the expert id this product's catalog uses.
 */
const EXPERT_PRESET = 'expert-'

/** How long a click waits for the host to publish a just-added employee's preset. */
const PRESET_READY_TIMEOUT_MS = 6000

/** Poll spacing while that wait runs. */
const PRESET_READY_POLL_MS = 400

/** How often the console is re-read, so a published, renamed, or retired employee reaches the library without a reload. */
const CATALOG_REFRESH_INTERVAL_MS = 5000

/** One panel's identity, sidebar placement, page, and entry icon. */
interface PanelRegistration {
  id: MainPanelId
  /** Sidebar order; the plugin-manager entry owns order 0. */
  order: number
  /** Locale key of the sidebar entry's caption. */
  key: SmartSecretaryKey
  component: (props: PanelProps) => ReactNode
  icon: (props: PropsRuntime<'sidebar.panellist'>) => ReactNode
}

/** The panels this plugin owns, in sidebar order. */
const PANELS: readonly PanelRegistration[] = [
  { id: PANEL_IDS.experts, order: 10, key: 'panel.experts', component: ExpertsPage, icon: ExpertsPanelIcon },
  { id: PANEL_IDS.dashboard, order: 20, key: 'panel.dashboard', component: DashboardPage, icon: DashboardPanelIcon },
  { id: PANEL_IDS.apps, order: 30, key: 'panel.apps', component: AppsPage, icon: AppsPanelIcon },
]

/**
 * Shadowing rank of the brand occupants. The product identity of this build
 * outranks the generic official mark, which occupies the same cells at 0.
 */
const BRAND_PRIORITY = -1

/**
 * Contribute the panels: the dictionary, one shared library instance, one main
 * seat per page, one sidebar entry per panel, and the blank-session workbench.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-smart-secretary: dictionaries')
  const t = ctx.locale.bind(NS)
  // One instance behind every seat, so a favourite toggled in a panel is
  // already there when the Hero mounts and a panel switch does not remount the
  // lists from scratch. It rides the business face rather than a store seat:
  // the Hero is a `session-maybe` occupant that renders before a blank Session
  // has an id, and a scoped store seat cannot resolve without one.
  const library = createLibraryStore().create()
  // The determination pool rides the same face: the case table writes the
  // filters and the selected case, the report reads them back.
  const pool = createNplStore().create()
  // One catalog behind the library, the apps panel, and the Hero: recency and
  // favourites are stored as expert ids, so every reader needs the same source.
  const catalog = createExpertCatalog()
  // Read the console once for every consumer; the library retries from its own
  // failure state, and the apps panel resolves stored ids against this snapshot.
  void catalog.load()
  // The console is the authority for employees, so the snapshot keeps being
  // re-read: a published, renamed, or retired employee then reaches the library
  // without a reload. A repeat keeps the ready snapshot while it refreshes, so
  // it does not flash the loading state.
  ctx.effect(() => {
    const timer = setInterval(() => { void catalog.load() }, CATALOG_REFRESH_INTERVAL_MS)
    return () => { clearInterval(timer) }
  }, 'ui-smart-secretary: expert catalog refresh')
  const face = (): PanelFace => ({
    openConversation: () => { ctx.layout.selectPanel(null) },
    // Leaving the Session view ends the plain-Hero session: returning to it
    // shows the workbench again.
    openPanel: (id: MainPanelId): void => { leavePlainHero(); ctx.layout.selectPanel(id) },
    enterPlainHero: (name: string) => { enterPlainHero(ctx.sessions.list.getSnapshot().ids, name) },
    library: {
      useLibrary: () => useSyncExternalStore(library.subscribe, library.getSnapshot),
      toggleFavorite: (id: string) => { library.actions.toggleFavorite(id) },
      rememberRecent: (id: string) => { library.actions.rememberRecent(id) },
    },
    pool: {
      useNpl: () => useSyncExternalStore(pool.subscribe, pool.getSnapshot),
      applyFilters: (keyword, verdict, stage) => { pool.actions.applyFilters(keyword, verdict, stage) },
      resetFilters: () => { pool.actions.resetFilters() },
      selectCase: (code: string) => { pool.actions.selectCase(code) },
      markDetermined: (code: string) => { pool.actions.markDetermined(code) },
    },
    experts: {
      useExperts: () => useSyncExternalStore(catalog.store.subscribe, catalog.store.getSnapshot),
      reload: () => { void catalog.load() },
      useExpert: (expert: ExpertCard) => { void startExpertConversation(ctx, expert) },
      removeExpert: (sessionId) => { void dropExpert(ctx, sessionId) },
      useActiveExpert: (sessionId) => useSyncExternalStore(ctx.sessions.list.subscribe, () => {
        const session = sessionId === undefined
          ? undefined
          : Object.values(ctx.sessions.list.getSnapshot().byId).find(entry => entry.id === sessionId)
        const preset = session?.projectionValues?.agentPreset
        if (typeof preset !== 'string' || !preset.startsWith(EXPERT_PRESET)) return undefined
        const id = preset.slice(EXPERT_PRESET.length)
        return catalog.store.getSnapshot().experts.find(expert => expert.id === id)
      }),
    },
  })

  for (const panel of PANELS) {
    ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: panel.id,
      locale: NS,
      inject: face,
    }, panel.component))
    ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist',
      id: panel.id,
      order: panel.order,
      label: () => t(panel.key),
      locale: NS,
    }, panel.icon))
  }

  // The accountability-determination employee is reached from its library card
  // rather than the sidebar, so its two pages occupy the main seat without a
  // sidebar entry of their own: the case pool, and the report a row opens.
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_IDS.npl,
    locale: NS,
    inject: face,
  }, NplResponsibilityPage))
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_IDS.nplReport,
    locale: NS,
    inject: face,
  }, NplReportPage))

  // The workbench occupies the Hero's content cell; the shell's own headline
  // stays the fallback, and the occupant renders it for the Sessions that came
  // from a digital employee.
  ctx.slots.inject('conversation.hero.frame', () => ctx.slots.register({
    name: 'conversation.hero.frame',
    id: 'smart-secretary-workbench',
    locale: NS,
    inject: face,
  }, WorkbenchHero))

  // The digital employees ride the composer's tool row, after the mode chips.
  // An employee composes a Session but is not a mode, and the library is the
  // one way in, so this seat only reports who the Session runs under. The row
  // is the one seat with a settled position and no size of its own to give up:
  // the ambient strip under the card centers its entries as a group, so a tag
  // there moves with whatever else the Session publishes.
  ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
    name: 'conversation.input.left',
    id: 'experts',
    locale: NS,
    inject: face,
  }, ExpertSeat))

  ctx.slots.inject('sidebar.brand.mark', () =>
    ctx.slots.inject('sidebar.brand.name', function* () {
      yield ctx.slots.register({ name: 'sidebar.brand.mark', priority: BRAND_PRIORITY }, SmartSecretaryBrandMark)
      yield ctx.slots.register(
        { name: 'sidebar.brand.name', priority: BRAND_PRIORITY, locale: NS },
        SmartSecretaryBrandName,
      )
    }))
}

/**
 * Wait until the host roster carries one employee's preset.
 *
 * The host registers one preset per expert from the same console the catalog
 * comes from and re-reads that console on its own interval, so an employee
 * published in between is registered one sync later. Waiting here is what lets
 * a click land without restarting the host; when the preset is already there,
 * the check costs one roster read.
 * @param ctx - the browser plugin context.
 * @param presetId - the preset identity to wait for.
 * @returns whether the host published it before the deadline.
 */
async function presetReady(ctx: ClientContext, presetId: string): Promise<boolean> {
  const deadline = Date.now() + PRESET_READY_TIMEOUT_MS
  for (;;) {
    const roster = await ctx.remote.agentPresets.list()
    if (roster.ok && roster.value.presets.some(preset => preset.id === presetId)) return true
    if (Date.now() >= deadline) return false
    await new Promise<void>(resolve => { setTimeout(resolve, PRESET_READY_POLL_MS) })
  }
}

/**
 * Open a conversation bound to one expert's Agent preset.
 *
 * A blank Session is the one the reader is about to see, so the preset is bound
 * to it rather than to a Session created here: that is the same composition the
 * new-session chip performs, and it keeps the Session catalog from filling up
 * with empty Sessions per expert tried. Only a reader already inside a started
 * Session needs a fresh one.
 * @param ctx - the browser plugin context.
 * @param expert - the catalog record whose conversation to start.
 */
async function startExpertConversation(ctx: ClientContext, expert: ExpertCard): Promise<void> {
  const presetId = `${EXPERT_PRESET}${expert.id}`
  // An employee the host has not registered yet is one the console published
  // after the host's last sync. Wait it out rather than opening under the
  // default composition; the wait only runs when the preset is genuinely absent.
  const ready = await presetReady(ctx, presetId)
  // A host that never answers leaves the catalog populated and the preset
  // absent, and the conversation opens anyway, under the default composition.
  if (!ready) ctx.logger.warn(`ui-smart-secretary: ${presetId} not registered; opening under the default composition`)
  const blank = Object.values(ctx.sessions.list.getSnapshot().byId)
    .find(session => session.blank && (session.retainedBy.mainView ?? 0) > 0)
  if (blank === undefined) {
    // The Session must land where the reader already works: an employee is a
    // composition, not a Workspace choice, so a Session created without one
    // would drop the Workspace the reader picked and ask for it again.
    const sessionId = await ctx.sessions.create({
      ...(ready ? { agentPreset: presetId } : {}),
    })
    enterPlainHero([sessionId, ...ctx.sessions.list.getSnapshot().ids], expert.name)
    ctx.uiWorkspace.openSession(sessionId)
    return
  }
  if (ready && blank.projectionValues?.agentPreset !== presetId) {
    const result = await ctx.remote.agentPresets.select(blank.id, presetId)
    if (!result.ok) ctx.logger.warn(`ui-smart-secretary: ${presetId} unavailable: ${result.error.message}`)
  }
  enterPlainHero(ctx.sessions.list.getSnapshot().ids, expert.name)
  ctx.layout.selectPanel(null)
}

/**
 * Drop one Session's employee by putting it back on the deployment's default
 * mode — the composition a New Session would get, which is what "no employee"
 * means to the preset the Session always carries.
 * @param ctx - the browser plugin context.
 * @param sessionId - the Session whose employee goes away.
 */
async function dropExpert(ctx: ClientContext, sessionId: SessionIdOf): Promise<void> {
  const roster = await ctx.remote.agentPresets.list()
  if (!roster.ok) {
    ctx.logger.warn(`ui-smart-secretary: preset roster unavailable: ${roster.error.message}`)
    return
  }
  const modes = roster.value.presets
  const fallback = modes.find(preset => preset.isDefault === true) ?? modes[0]
  /* v8 ignore next -- a deployment registering no mode at all has no default to fall back to. */
  if (fallback === undefined) return
  const result = await ctx.remote.agentPresets.select(sessionId, fallback.id)
  // A Session that already started keeps the composition its history was
  // produced under, and the Host refuses the swap.
  if (!result.ok) ctx.logger.warn(`ui-smart-secretary: ${fallback.id} unavailable: ${result.error.message}`)
  // The welcome the employee claimed goes with it: the Hero greets the employee
  // by name, and that name is exactly what just went away.
  leavePlainHero()
}