import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Home, Menu, Send, X } from 'lucide-react'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import FdeStudioWorkbench from '../packages/fde-workbench/client/src/client/FdeStudioWorkbench.tsx'
import {
  DeployIcon,
  EvalIcon,
  OntologyIcon,
  ProjectsIcon,
  SkillsIcon,
  SpecIcon,
} from '../packages/fde-workbench/client/src/client/icons.tsx'
import {
  en as fdeEn,
  zh as fdeZh,
  type FdeLocaleKey,
} from '../packages/fde-workbench/client/src/client/locales.ts'
import { AppsPage } from '../packages/client/ui-smart-secretary/src/client/apps/AppsPage.tsx'
import {
  SmartSecretaryBrandMark,
  SmartSecretaryBrandName,
} from '../packages/client/ui-smart-secretary/src/client/Brand.tsx'
import { createLibraryStore } from '../packages/client/ui-smart-secretary/src/client/contract/library-store.ts'
import { createNplStore } from '../packages/client/ui-smart-secretary/src/client/contract/npl-store.ts'
import {
  PANEL_IDS,
  type PanelFace,
  type PanelProps,
} from '../packages/client/ui-smart-secretary/src/client/contract/panel.ts'
import { DashboardPage } from '../packages/client/ui-smart-secretary/src/client/dashboard/DashboardPage.tsx'
import { WORKPAGE_EMPLOYEE } from '../packages/client/ui-smart-secretary/src/client/demo-data.ts'
import {
  createExpertCatalog,
  type ExpertCard,
} from '../packages/client/ui-smart-secretary/src/client/experts/expert-catalog.ts'
import { ExpertsPage } from '../packages/client/ui-smart-secretary/src/client/experts/ExpertsPage.tsx'
import { NplReportPage } from '../packages/client/ui-smart-secretary/src/client/experts/NplReportPage.tsx'
import { NplResponsibilityPage } from '../packages/client/ui-smart-secretary/src/client/experts/NplResponsibilityPage.tsx'
import { WorkbenchHero } from '../packages/client/ui-smart-secretary/src/client/hero/WorkbenchHero.tsx'
import {
  enterPlainHero,
  leavePlainHero,
} from '../packages/client/ui-smart-secretary/src/client/hero-mode.ts'
import {
  en as secretaryEn,
  zh as secretaryZh,
  type SmartSecretaryKey,
} from '../packages/client/ui-smart-secretary/src/client/locales.ts'
import {
  AppsPanelIcon,
  DashboardPanelIcon,
  ExpertsPanelIcon,
} from '../packages/client/ui-smart-secretary/src/client/panel-icons.tsx'
import { WorkbenchReportBar } from './components/WorkbenchReportBar.tsx'
import { createTranslator, type LocaleCode } from './utils/i18n.ts'

type FdePageKey = 'projects' | 'spec' | 'ontology' | 'skills' | 'platform' | 'eval'

type ActiveViewId =
  | 'hero'
  | 'secretary.experts'
  | 'secretary.dashboard'
  | 'secretary.apps'
  | 'secretary.experts.npl'
  | 'secretary.experts.npl.report'
  | 'fde.projects'
  | 'fde.spec'
  | 'fde.ontology'
  | 'fde.skills'
  | 'fde.deploy'
  | 'fde.eval'

const FDE_PANEL_TO_PAGE: Record<
  'fde.projects' | 'fde.spec' | 'fde.ontology' | 'fde.skills' | 'fde.deploy' | 'fde.eval',
  FdePageKey
> = {
  'fde.projects': 'projects',
  'fde.spec': 'spec',
  'fde.ontology': 'ontology',
  'fde.skills': 'skills',
  'fde.deploy': 'platform',
  'fde.eval': 'eval',
}

const FDE_PAGE_TO_PANEL: Record<FdePageKey, ActiveViewId> = {
  projects: 'fde.projects',
  spec: 'fde.spec',
  ontology: 'fde.ontology',
  skills: 'fde.skills',
  platform: 'fde.deploy',
  eval: 'fde.eval',
}

const FDE_NAV_ITEMS: ReadonlyArray<{
  id: 'fde.projects' | 'fde.spec' | 'fde.ontology' | 'fde.skills' | 'fde.deploy' | 'fde.eval'
  localeKey: FdeLocaleKey
  icon: () => ReactNode
}> = [
  { id: 'fde.projects', localeKey: 'panel.projects', icon: ProjectsIcon },
  { id: 'fde.spec', localeKey: 'panel.spec', icon: SpecIcon },
  { id: 'fde.ontology', localeKey: 'panel.ontology', icon: OntologyIcon },
  { id: 'fde.skills', localeKey: 'panel.skills', icon: SkillsIcon },
  { id: 'fde.deploy', localeKey: 'panel.deploy', icon: DeployIcon },
  { id: 'fde.eval', localeKey: 'panel.eval', icon: EvalIcon },
]

// Single shared store instances across all panels (mirrors ui-smart-secretary/src/client/apply.ts)
const libraryStore = createLibraryStore().create()
const nplStore = createNplStore().create()
const expertCatalog = createExpertCatalog()

const DEMO_SESSION_IDS = ['sess-01', 'sess-02', 'sess-03', 'sess-04', 'sess-05', 'sess-06'] as const

export function App(): ReactNode {
  const [locale, setLocale] = useState<LocaleCode>('zh')
  const [workbenchMode, setWorkbenchMode] = useState<'dual' | 'fde' | 'secretary'>('dual')
  const [activeView, setActiveView] = useState<ActiveViewId>('fde.projects')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [activeExpert, setActiveExpert] = useState<ExpertCard | undefined>(undefined)
  const [taskInput, setTaskInput] = useState('')
  const [taskReplies, setTaskReplies] = useState<Array<{ prompt: string; reply: string }>>([])
  const taskInputRef = useRef<HTMLInputElement | null>(null)

  const librarySnapshot = useSyncExternalStore(libraryStore.subscribe, libraryStore.getSnapshot)
  const expertsSnapshot = useSyncExternalStore(
    expertCatalog.store.subscribe,
    expertCatalog.store.getSnapshot,
  )

  useEffect(() => {
    void expertCatalog.load()
    let cancelled = false
    fetch('/api/fde/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { mode?: string } | null) => {
        if (cancelled || !data?.mode) return
        if (data.mode === 'fde' || data.mode === 'secretary' || data.mode === 'dual') {
          setWorkbenchMode(data.mode)
          if (data.mode === 'secretary') {
            setActiveView((prev) => (prev.startsWith('fde.') ? 'hero' : prev))
          } else if (data.mode === 'fde') {
            setActiveView((prev) => (prev.startsWith('fde.') ? prev : 'fde.projects'))
          }
        }
      })
      .catch(() => {
        // Keep dual mode fallback when running standalone without API server
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!drawerOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [drawerOpen])

  const tSecretary = useMemo(
    () => createTranslator<SmartSecretaryKey>({ zh: secretaryZh, en: secretaryEn }, locale),
    [locale],
  )
  const tFde = useMemo(
    () => createTranslator<FdeLocaleKey>({ zh: fdeZh, en: fdeEn }, locale),
    [locale],
  )

  const selectView = (next: ActiveViewId) => {
    if (next !== 'hero') {
      leavePlainHero()
    }
    setActiveView(next)
    setDrawerOpen(false)
  }

  const panelFace: PanelFace = useMemo(
    () => ({
      openConversation: () => {
        setActiveView('hero')
        setDrawerOpen(false)
      },
      openPanel: (id: MainPanelId) => {
        leavePlainHero()
        setActiveView(id as ActiveViewId)
        setDrawerOpen(false)
      },
      enterPlainHero: (name: string) => {
        enterPlainHero(DEMO_SESSION_IDS, name)
      },
      library: {
        useLibrary: () => useSyncExternalStore(libraryStore.subscribe, libraryStore.getSnapshot),
        toggleFavorite: (id: string) => {
          libraryStore.actions.toggleFavorite(id)
        },
        rememberRecent: (id: string) => {
          libraryStore.actions.rememberRecent(id)
        },
      },
      pool: {
        useNpl: () => useSyncExternalStore(nplStore.subscribe, nplStore.getSnapshot),
        applyFilters: (keyword, verdict, stage) => {
          nplStore.actions.applyFilters(keyword, verdict, stage)
        },
        resetFilters: () => {
          nplStore.actions.resetFilters()
        },
        selectCase: (code: string) => {
          nplStore.actions.selectCase(code)
        },
        markDetermined: (code: string) => {
          nplStore.actions.markDetermined(code)
        },
      },
      experts: {
        useExperts: () =>
          useSyncExternalStore(expertCatalog.store.subscribe, expertCatalog.store.getSnapshot),
        reload: () => {
          void expertCatalog.load()
        },
        useExpert: (expert: ExpertCard) => {
          if (expert.name === WORKPAGE_EMPLOYEE) {
            leavePlainHero()
            setActiveView('secretary.experts.npl')
            setDrawerOpen(false)
            return
          }
          setActiveExpert(expert)
          enterPlainHero(DEMO_SESSION_IDS, expert.name)
          setActiveView('hero')
          setDrawerOpen(false)
        },
        removeExpert: () => {
          setActiveExpert(undefined)
          leavePlainHero()
        },
        useActiveExpert: () => activeExpert,
      },
    }),
    [activeExpert],
  )

  const sharedPanelProps: PanelProps = {
    t: tSecretary as PanelProps['t'],
    useSessions: <R,>(selector: (snapshot: { ids: readonly string[] }) => R): R =>
      selector({ ids: DEMO_SESSION_IDS }),
    ...panelFace,
  }

  const expertNameMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const item of expertsSnapshot.experts) {
      map.set(item.id, item.name)
    }
    return map
  }, [expertsSnapshot.experts])

  const favoriteNames = useMemo(
    () =>
      librarySnapshot.favorites
        .map((id) => expertNameMap.get(id))
        .filter((name): name is string => Boolean(name)),
    [expertNameMap, librarySnapshot.favorites],
  )

  const recentNames = useMemo(
    () =>
      librarySnapshot.recent
        .map((id) => expertNameMap.get(id))
        .filter((name): name is string => Boolean(name)),
    [expertNameMap, librarySnapshot.recent],
  )

  const handleTaskSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    const trimmed = taskInput.trim()
    if (!trimmed) return
    const speaker = activeExpert
      ? locale === 'zh'
        ? `「${activeExpert.name}」`
        : `"${activeExpert.name}"`
      : locale === 'zh'
        ? '随身秘书'
        : 'Smart Secretary'
    const reply =
      locale === 'zh'
        ? `${speaker}已受理任务：「${trimmed}」。已关联当前工作区知识库与业务规则，可随时切换至左侧「智能体交付中心」或「数字员工」面板继续协同处理。`
        : `${speaker} accepted task: "${trimmed}". Workspace knowledge base and business rules are linked; switch to Agent Delivery Center or Digital Employees in the navigation panel to continue.`
    setTaskReplies((prev) => [...prev, { prompt: trimmed, reply }])
    setTaskInput('')
  }

  const isFdeView = activeView.startsWith('fde.')
  const activeFdePage: FdePageKey = isFdeView
    ? FDE_PANEL_TO_PAGE[activeView as keyof typeof FDE_PANEL_TO_PAGE]
    : 'projects'

  const currentViewTitle = useMemo(() => {
    if (isFdeView) {
      const matched = FDE_NAV_ITEMS.find((item) => item.id === activeView)
      return matched ? tFde(matched.localeKey) : 'FDE Studio'
    }
    if (activeView === 'hero') return locale === 'zh' ? '工作台' : 'Workbench'
    if (activeView === 'secretary.experts') return tSecretary('panel.experts')
    if (activeView === 'secretary.dashboard') return tSecretary('panel.dashboard')
    if (activeView === 'secretary.apps') return tSecretary('panel.apps')
    if (activeView === 'secretary.experts.npl') return WORKPAGE_EMPLOYEE
    return locale === 'zh' ? '责任认定报告' : 'Accountability Report'
  }, [activeView, isFdeView, locale, tFde, tSecretary])

  return (
    <div className="dsh-shell">
      {/* Compact Mobile Top Bar (<= 1023px) */}
      <div className="dsh-mobile-bar">
        <div className="dsh-mobile-left">
          <button
            type="button"
            className="dsh-mobile-menu-btn"
            aria-label={locale === 'zh' ? '打开导航菜单' : 'Open navigation menu'}
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
          >
            <Menu size={18} />
          </button>
          <span className="dsh-mobile-title">{currentViewTitle}</span>
        </div>

        <div className="dsh-lang-toggle" role="group" aria-label={locale === 'zh' ? '切换语言' : 'Switch language'}>
          <button
            type="button"
            className="dsh-lang-btn"
            data-active={locale === 'zh'}
            onClick={() => setLocale('zh')}
          >
            中文
          </button>
          <button
            type="button"
            className="dsh-lang-btn"
            data-active={locale === 'en'}
            onClick={() => setLocale('en')}
          >
            EN
          </button>
        </div>
      </div>

      {/* Mobile Drawer Backdrop */}
      {drawerOpen ? (
        <div
          className="dsh-drawer-backdrop"
          aria-hidden="true"
          onClick={() => setDrawerOpen(false)}
        />
      ) : null}

      <aside
        className="dsh-sidebar"
        data-open={drawerOpen}
        aria-label={locale === 'zh' ? '主导航' : 'Primary navigation'}
      >
        <div className="dsh-brand-row">
          <div className="dsh-brand-lockup">
            <SmartSecretaryBrandMark />
            <SmartSecretaryBrandName t={tSecretary as PanelProps['t']} />
          </div>
          <button
            type="button"
            className="dsh-drawer-close"
            aria-label={locale === 'zh' ? '关闭导航菜单' : 'Close navigation menu'}
            onClick={() => setDrawerOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        {workbenchMode !== 'fde' ? (
          <nav className="dsh-nav-group" aria-label={locale === 'zh' ? '随身秘书' : 'Smart Secretary'}>
            <div className="dsh-nav-heading">{locale === 'zh' ? '随身秘书' : 'Smart Secretary'}</div>
            <button
              type="button"
              className="dsh-nav-btn"
              aria-current={activeView === 'hero' ? 'page' : undefined}
              onClick={() => {
                setActiveExpert(undefined)
                leavePlainHero()
                selectView('hero')
              }}
            >
              <span className="dsh-nav-icon" aria-hidden="true">
                <Home size={16} />
              </span>
              <span>{locale === 'zh' ? '工作台' : 'Workbench'}</span>
            </button>
            <button
              type="button"
              className="dsh-nav-btn"
              aria-current={
                activeView === 'secretary.experts' ||
                activeView === 'secretary.experts.npl' ||
                activeView === 'secretary.experts.npl.report'
                  ? 'page'
                  : undefined
              }
              onClick={() => selectView('secretary.experts')}
            >
              <span className="dsh-nav-icon" aria-hidden="true">
                <ExpertsPanelIcon size={16} />
              </span>
              <span>{tSecretary('panel.experts')}</span>
            </button>
            <button
              type="button"
              className="dsh-nav-btn"
              aria-current={activeView === 'secretary.dashboard' ? 'page' : undefined}
              onClick={() => selectView('secretary.dashboard')}
            >
              <span className="dsh-nav-icon" aria-hidden="true">
                <DashboardPanelIcon size={16} />
              </span>
              <span>{tSecretary('panel.dashboard')}</span>
            </button>
            <button
              type="button"
              className="dsh-nav-btn"
              aria-current={activeView === 'secretary.apps' ? 'page' : undefined}
              onClick={() => selectView('secretary.apps')}
            >
              <span className="dsh-nav-icon" aria-hidden="true">
                <AppsPanelIcon size={16} />
              </span>
              <span>{tSecretary('panel.apps')}</span>
            </button>
          </nav>
        ) : null}

        {workbenchMode !== 'secretary' ? (
          <nav className="dsh-nav-group" aria-label={locale === 'zh' ? '智能体交付中心' : 'Agent Delivery Center'}>
            <div className="dsh-nav-heading">
              {locale === 'zh' ? '智能体交付中心' : 'Agent Delivery Center'}
            </div>
            {FDE_NAV_ITEMS.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  type="button"
                  className="dsh-nav-btn"
                  aria-current={activeView === item.id ? 'page' : undefined}
                  onClick={() => selectView(item.id)}
                >
                  <span className="dsh-nav-icon" aria-hidden="true">
                    <Icon />
                  </span>
                  <span>{tFde(item.localeKey)}</span>
                </button>
              )
            })}
          </nav>
        ) : null}

        <div className="dsh-sidebar-footer">
          <span className="text-[11.5px] text-slate-400">
            {locale === 'zh' ? '界面语言' : 'Language'}
          </span>
          <div className="dsh-lang-toggle" role="group" aria-label={locale === 'zh' ? '切换语言' : 'Switch language'}>
            <button
              type="button"
              className="dsh-lang-btn"
              data-active={locale === 'zh'}
              onClick={() => setLocale('zh')}
            >
              中文
            </button>
            <button
              type="button"
              className="dsh-lang-btn"
              data-active={locale === 'en'}
              onClick={() => setLocale('en')}
            >
              EN
            </button>
          </div>
        </div>
      </aside>

      <main className="dsh-main">
        {isFdeView ? (
          <FdeStudioWorkbench
            initialPage={activeFdePage}
            locale={locale}
            onNavigate={(nextPage) => {
              setActiveView(FDE_PAGE_TO_PANEL[nextPage])
            }}
          />
        ) : (
          <div key={activeView} className="dsh-panel-enter">
            {activeView === 'hero' ? (
              <div className="dsh-hero-wrap">
                <WorkbenchHero
                  hero
                  t={tSecretary as PanelProps['t']}
                  {...panelFace}
                  onQuickPrompt={(prompt) => {
                    setTaskInput(prompt)
                    requestAnimationFrame(() => taskInputRef.current?.focus())
                  }}
                >
                  <form className="dsh-hero-composer" onSubmit={handleTaskSubmit}>
                    <div className="dsh-hero-input-row">
                      <input
                        ref={taskInputRef}
                        className="dsh-hero-input"
                        value={taskInput}
                        onChange={(event) => {
                          setTaskInput(event.target.value)
                        }}
                        placeholder={
                          activeExpert
                            ? locale === 'zh'
                              ? `向「${activeExpert.name}」发送任务指令...`
                              : `Send a task instruction to "${activeExpert.name}"...`
                            : locale === 'zh'
                              ? '输入要处理的业务任务，或从左侧选择数字员工与交付中心模块...'
                              : 'Enter a business task, or select a digital employee or delivery module...'
                        }
                        aria-label={locale === 'zh' ? '输入任务指令' : 'Enter task instruction'}
                      />
                      <button
                        type="submit"
                        className="dsh-prim-btn dsh-prim-btn--primary"
                        disabled={taskInput.trim() === ''}
                      >
                        <Send size={14} />
                        <span>{locale === 'zh' ? '发送' : 'Send'}</span>
                      </button>
                    </div>
                    {taskReplies.map((item, idx) => (
                      <div key={idx} className="dsh-hero-reply">
                        <div className="dsh-hero-reply-prompt">{item.prompt}</div>
                        <div>{item.reply}</div>
                      </div>
                    ))}
                  </form>
                </WorkbenchHero>

                <WorkbenchReportBar
                  locale={locale}
                  activeExpert={activeExpert}
                  sessionCount={DEMO_SESSION_IDS.length}
                  favoriteNames={favoriteNames}
                  recentNames={recentNames}
                  taskReplies={taskReplies}
                />
              </div>
            ) : activeView === PANEL_IDS.experts ? (
              <ExpertsPage {...sharedPanelProps} />
            ) : activeView === PANEL_IDS.dashboard ? (
              <DashboardPage {...sharedPanelProps} />
            ) : activeView === PANEL_IDS.apps ? (
              <AppsPage {...sharedPanelProps} />
            ) : activeView === PANEL_IDS.npl ? (
              <NplResponsibilityPage {...sharedPanelProps} />
            ) : (
              <NplReportPage {...sharedPanelProps} />
            )}
          </div>
        )}
      </main>
    </div>
  )
}
