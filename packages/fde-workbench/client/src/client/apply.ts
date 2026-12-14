import { createElement, type ReactNode } from 'react'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import FdeStudioWorkbench from './FdeStudioWorkbench.tsx'
import { DeployIcon, EvalIcon, OntologyIcon, ProjectsIcon, SkillsIcon, SpecIcon } from './icons.tsx'
import { NS, en, zh, type FdeLocaleKey } from './locales.ts'

export const inject = ['slots', 'layout', 'locale'] as const

type StudioPageKey = 'projects' | 'spec' | 'ontology' | 'skills' | 'platform' | 'eval'

interface FdePanelDef {
  id: MainPanelId
  order: number
  key: FdeLocaleKey
  page: StudioPageKey
  icon: (props: PropsRuntime<'sidebar.panellist'>) => ReactNode
}

const PANELS: readonly FdePanelDef[] = [
  { id: 'fde.projects' as MainPanelId, order: 40, key: 'panel.projects', page: 'projects', icon: ProjectsIcon },
  { id: 'fde.spec' as MainPanelId, order: 41, key: 'panel.spec', page: 'spec', icon: SpecIcon },
  { id: 'fde.ontology' as MainPanelId, order: 42, key: 'panel.ontology', page: 'ontology', icon: OntologyIcon },
  { id: 'fde.skills' as MainPanelId, order: 43, key: 'panel.skills', page: 'skills', icon: SkillsIcon },
  { id: 'fde.deploy' as MainPanelId, order: 44, key: 'panel.deploy', page: 'platform', icon: DeployIcon },
  { id: 'fde.eval' as MainPanelId, order: 45, key: 'panel.eval', page: 'eval', icon: EvalIcon },
]

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'fde-workbench-client: dictionaries')
  const t = ctx.locale.bind(NS)

  const pageToPanelId: Record<StudioPageKey, MainPanelId> = {
    projects: 'fde.projects' as MainPanelId,
    spec: 'fde.spec' as MainPanelId,
    ontology: 'fde.ontology' as MainPanelId,
    skills: 'fde.skills' as MainPanelId,
    platform: 'fde.deploy' as MainPanelId,
    eval: 'fde.eval' as MainPanelId,
  }

  for (const panel of PANELS) {
    const PanelComponent = (): ReactNode =>
      createElement(FdeStudioWorkbench, {
        initialPage: panel.page,
        onNavigate: (nextPage) => {
          ctx.layout.selectPanel(pageToPanelId[nextPage])
        },
      })

    ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: panel.id,
      locale: NS,
    }, PanelComponent))

    ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist',
      id: panel.id,
      order: panel.order,
      locale: NS,
      label: () => t(panel.key),
    }, panel.icon))
  }
}
