/** Digital-employee library panel: search, category filter, save, and open one employee. */

import { useMemo, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import {
  Button,
  IconPinFillRegular,
  IconPinOutlineRegular,
  IconSearchOutlineRegular,
  Input,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ExpertCard } from './expert-catalog.ts'
import type { PanelProps } from '../contract/panel.ts'
import { EmptyState } from '../EmptyState.tsx'
import { PanelPage } from '../PanelPage.tsx'
import { ExpertDetailDialog } from './ExpertDetailDialog.tsx'
import css from './ExpertsPage.module.css'

/** The category chip that clears the category filter. */
const ALL_CATEGORY = ''

/**
 * Render the digital-employee library.
 * @param props - the panel seat, `t`, the panel face, and the shared library.
 * @returns the library panel.
 */
export function ExpertsPage(props: PanelProps): ReactNode {
  const { t, library, experts } = props
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState(ALL_CATEGORY)
  const [openId, setOpenId] = useState<string | null>(null)
  const { favorites } = library.useLibrary()
  const catalog = experts.useExperts()

  const categories = useMemo(
    () => [...new Set(catalog.experts.map(expert => expert.category).filter(name => name !== ''))],
    [catalog.experts],
  )
  const listed = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return catalog.experts.filter((expert) => {
      if (category !== ALL_CATEGORY && expert.category !== category) return false
      if (needle === '') return true
      return expert.name.toLowerCase().includes(needle)
        || expert.summary.toLowerCase().includes(needle)
        || expert.skills.some(skill => skill.toLowerCase().includes(needle))
    })
  }, [catalog.experts, query, category])

  const open = openId === null ? undefined : catalog.experts.find(expert => expert.id === openId)

  return (
    <PanelPage
      eyebrow={t('experts.eyebrow')}
      heading={t('experts.title')}
      intro={t('experts.intro')}
      aside={(
        <Input
          className={clsx(css.search)}
          icon={<IconSearchOutlineRegular size={14} />}
          type="search"
          value={query}
          placeholder={t('experts.search')}
          aria-label={t('experts.searchLabel')}
          onChange={event => { setQuery(event.target.value) }}
        />
      )}
    >
      <nav className={css.categories}>
        <CategoryButton active={category === ALL_CATEGORY} onClick={() => { setCategory(ALL_CATEGORY) }}>
          {t('experts.filter.all')}
        </CategoryButton>
        {categories.map(name => (
          <CategoryButton key={name} active={category === name} onClick={() => { setCategory(name) }}>
            {name}
          </CategoryButton>
        ))}
      </nav>

      {catalog.phase === 'failed'
        ? (
          <EmptyState
            heading={t('experts.failed')}
            body={catalog.error}
            action={<Button variant="outline" onClick={() => { experts.reload() }}>{t('experts.retry')}</Button>}
          />
        )
        : listed.length === 0
          ? <EmptyState heading={t('experts.empty')} body={t('experts.emptyBody')} />
          : (
            <div className={css.grid}>
              {listed.map(expert => (
                <EmployeeCard
                  key={expert.id}
                  expert={expert}
                  saved={favorites.includes(expert.id)}
                  detailLabel={t('experts.open', { name: expert.name })}
                  favoriteLabel={t(favorites.includes(expert.id) ? 'experts.favorite.remove' : 'experts.favorite.add')}
                  onOpen={() => { setOpenId(expert.id) }}
                  onToggleFavorite={() => { library.toggleFavorite(expert.id) }}
                />
              ))}
            </div>
          )}

      {open === undefined ? null : (
        <ExpertDetailDialog
          expert={open}
          t={t}
          onClose={() => { setOpenId(null) }}
          onUse={() => {
            library.rememberRecent(open.id)
            experts.useExpert(open)
          }}
        />
      )}
    </PanelPage>
  )
}

/** One category chip. */
function CategoryButton({ active, onClick, children }: {
  active: boolean
  onClick: () => void
  children: ReactNode
}): ReactNode {
  return (
    <button type="button" className={clsx(css.category, active && css.categoryActive)} onClick={onClick}>{children}</button>
  )
}

/** One employee card: identity, summary, tags, and the save toggle. */
function EmployeeCard({ expert, saved, detailLabel, favoriteLabel, onOpen, onToggleFavorite }: {
  expert: ExpertCard
  saved: boolean
  detailLabel: string
  favoriteLabel: string
  onOpen: () => void
  onToggleFavorite: () => void
}): ReactNode {
  return (
    <article className={css.card}>
      <button type="button" className={css.cardBody} aria-label={detailLabel} onClick={onOpen}>
        <span className={css.cardHead}>
          <span className={css.avatar}>{expert.name.slice(0, 1)}</span>
          <span className={css.name}>{expert.name}</span>
        </span>
        <span className={css.summary}>{expert.summary}</span>
        <span className={css.tags}>
          {expert.category === '' ? null : <span className={clsx(css.tag, css.categoryTag)}>{expert.category}</span>}
          {expert.skills.map(skill => <span key={skill} className={css.tag}>{skill}</span>)}
        </span>
      </button>
      <button type="button" className={css.favorite} aria-label={favoriteLabel} onClick={onToggleFavorite}>
        {saved ? <IconPinFillRegular size={16} /> : <IconPinOutlineRegular size={16} />}
      </button>
    </article>
  )
}