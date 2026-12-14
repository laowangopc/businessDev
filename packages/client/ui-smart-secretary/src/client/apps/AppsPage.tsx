/** Personal apps panel: the employees a reader recently used or saved. */

import { useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, IconPinFillRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ExpertCard } from '../experts/expert-catalog.ts'
import { PANEL_IDS, type PanelProps } from '../contract/panel.ts'
import { EmptyState } from '../EmptyState.tsx'
import { PanelPage } from '../PanelPage.tsx'
import css from './AppsPage.module.css'

/** Which personal list the page is showing. */
type AppsTab = 'recent' | 'favorite'

/**
 * Render the personal apps panel.
 * @param props - the panel seat, `t`, the panel face, and the shared library.
 * @returns the apps panel.
 */
export function AppsPage(props: PanelProps): ReactNode {
  const { t, library, openPanel, experts } = props
  const [tab, setTab] = useState<AppsTab>('recent')
  const { recent, favorites } = library.useLibrary()
  const catalog = experts.useExperts()
  const byId = new Map(catalog.experts.map(expert => [expert.id, expert]))
  const listed = (tab === 'recent' ? recent : favorites)
    .map(id => byId.get(id))
    .filter((expert): expert is ExpertCard => expert !== undefined)

  return (
    <PanelPage
      eyebrow={t('apps.eyebrow')}
      heading={t('apps.title')}
      intro={t('apps.intro')}
      aside={(
        <Button variant="outline" icon={<IconPinFillRegular size={14} />} onClick={() => { openPanel(PANEL_IDS.experts) }}>
          {t('apps.discover')}
        </Button>
      )}
    >
      <div className={css.tabs}>
        <button
          type="button"
          className={clsx(css.tab, tab === 'recent' && css.tabActive)}
          onClick={() => { setTab('recent') }}
        >
          {t('apps.tab.recent')}
        </button>
        <button
          type="button"
          className={clsx(css.tab, tab === 'favorite' && css.tabActive)}
          onClick={() => { setTab('favorite') }}
        >
          {t('apps.tab.favorite')}
        </button>
      </div>

      {listed.length === 0
        ? (
          <EmptyState
            heading={t(tab === 'recent' ? 'apps.empty.recentHeading' : 'apps.empty.heading')}
            body={t(tab === 'recent' ? 'apps.empty.recentBody' : 'apps.empty.body')}
            action={(
              <Button variant="outline" onClick={() => { openPanel(PANEL_IDS.experts) }}>
                {t('apps.empty.action')}
              </Button>
            )}
          />
        )
        : (
          <div className={css.grid}>
            {listed.map(expert => (
              <article key={expert.id} className={css.card}>
                <button
                  type="button"
                  className={css.favorite}
                  aria-label={t('experts.favorite.remove')}
                  onClick={() => { library.toggleFavorite(expert.id) }}
                >
                  <IconPinFillRegular size={16} />
                </button>
                <div className={css.cardHead}>
                  <span className={css.avatar}>{expert.name.slice(0, 1)}</span>
                  <span className={css.name}>{expert.name}</span>
                </div>
                <p className={css.summary}>{expert.summary}</p>
                <div className={css.footer}>
                  <span className={css.category}>{expert.category}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      library.rememberRecent(expert.id)
                      experts.useExpert(expert)
                    }}
                  >
                    {t('apps.use')}
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )}
    </PanelPage>
  )
}