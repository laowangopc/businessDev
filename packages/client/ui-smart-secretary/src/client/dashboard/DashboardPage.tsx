/** Usage dashboard panel: real workspace counts plus the prototype's trend charts. */

import type { CSSProperties, ReactNode } from 'react'
import { CATEGORY_SHARE, WEEKDAY_KEYS, WEEKLY_TASKS, WEEKLY_WEEKDAYS } from '../demo-data.ts'
import type { SmartSecretaryKey } from '../locales.ts'
import { RECENT_LIMIT } from '../contract/library-store.ts'
import type { PanelProps } from '../contract/panel.ts'
import { PanelPage } from '../PanelPage.tsx'
import css from './DashboardPage.module.css'

/** Drawing box of the trend chart. */
const TREND_WIDTH = 360
const TREND_HEIGHT = 180
/** Vertical breathing room kept inside the trend chart's drawing box. */
const TREND_INSET = 14

/** Share-bar fills in category order. */
const TONES: readonly string[] = [
  css.tone1 ?? '', css.tone2 ?? '', css.tone3 ?? '', css.tone4 ?? '',
]

/**
 * Render the usage dashboard.
 * @param props - the panel seat, `t`, the panel face, and the shared library.
 * @returns the dashboard panel.
 */
export function DashboardPage(props: PanelProps): ReactNode {
  const { t, library, useSessions } = props
  const tasks = useSessions(snapshot => snapshot.ids.length)
  const { recent, favorites } = library.useLibrary()
  const now = new Date()
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const peak = Math.max(...WEEKLY_TASKS)

  return (
    <PanelPage
      eyebrow={t('dashboard.eyebrow')}
      heading={t('dashboard.title')}
      intro={t('dashboard.intro')}
      aside={<span className={css.updatedAt}>{t('dashboard.updatedAt', { time: clock })}</span>}
    >
      <div className={css.metrics}>
        <Metric
          caption={t('dashboard.stat.tasks')}
          value={tasks.toLocaleString()}
          hint={t('dashboard.stat.tasksHint')}
        />
        <Metric
          caption={t('dashboard.stat.recent')}
          value={recent.length.toLocaleString()}
          hint={t('dashboard.stat.recentHint', { limit: RECENT_LIMIT })}
        />
        <Metric
          caption={t('dashboard.stat.favorites')}
          value={favorites.length.toLocaleString()}
          hint={t('dashboard.stat.favoritesHint')}
        />
      </div>

      <div className={css.charts}>
        <section className={css.card}>
          <header className={css.cardHead}>
            <h2 className={css.cardTitle}>{t('dashboard.chart.tasks')}</h2>
            <span className={css.cardUnit}>{t('dashboard.chart.tasksUnit')}</span>
          </header>
          <div className={css.bars}>
            {WEEKLY_TASKS.map((value, index) => (
              <div
                key={index}
                className={css.barSlot}
                style={{ '--value': `${Math.round((value / peak) * 100)}%` } as CSSProperties}
              >
                <span className={css.barValue}>{value}</span>
                <span className={css.bar} />
                <span className={css.barDay}>{t(weekdayKey(index))}</span>
              </div>
            ))}
          </div>
        </section>

        <section className={css.card}>
          <header className={css.cardHead}>
            <h2 className={css.cardTitle}>{t('dashboard.chart.trend')}</h2>
            <span className={css.cardUnit}>{t('dashboard.chart.trendUnit')}</span>
          </header>
          <div className={css.line}>
            <svg viewBox={`0 0 ${TREND_WIDTH} ${TREND_HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
              <polygon className={css.lineArea} points={areaPoints(WEEKLY_TASKS, peak)} />
              <polyline className={css.linePath} points={trendPoints(WEEKLY_TASKS, peak)} />
            </svg>
            <div className={css.axis}>
              {WEEKLY_WEEKDAYS.map((day, index) => <span key={day}>{t(weekdayKey(index))}</span>)}
            </div>
          </div>
        </section>
      </div>

      <section className={css.card}>
        <header className={css.cardHead}>
          <h2 className={css.cardTitle}>{t('dashboard.category.title')}</h2>
          <span className={css.cardUnit}>{t('dashboard.category.unit')}</span>
        </header>
        <div className={css.categoryGrid}>
          {CATEGORY_SHARE.map(([name, share], index) => (
            <div key={name} className={css.categoryRow}>
              <div className={css.categoryHead}>
                <span>{name}</span>
                <b className={css.categoryShare}>{`${share}%`}</b>
              </div>
              <span className={css.track}>
                <span
                  className={`${css.fill} ${TONES[index] ?? ''}`}
                  style={{ '--share': `${share}%` } as CSSProperties}
                />
              </span>
            </div>
          ))}
        </div>
      </section>
    </PanelPage>
  )
}

/** Polyline coordinates of the trend chart, scaled into its drawing box. */
function trendPoints(values: readonly number[], peak: number): string {
  const step = values.length > 1 ? TREND_WIDTH / (values.length - 1) : 0
  return values.map((value, index) => {
    const x = Math.round(index * step)
    const y = Math.round(TREND_HEIGHT - TREND_INSET - (value / peak) * (TREND_HEIGHT - TREND_INSET * 2))
    return `${x},${y}`
  }).join(' ')
}

/** Closed outline under the trend line, filling the chart's baseline. */
function areaPoints(values: readonly number[], peak: number): string {
  return `0,${TREND_HEIGHT} ${trendPoints(values, peak)} ${TREND_WIDTH},${TREND_HEIGHT}`
}

/** Weekday locale key of one axis position, `WEEKLY_TASKS` order. */
function weekdayKey(index: number): SmartSecretaryKey {
  return WEEKDAY_KEYS[WEEKLY_WEEKDAYS[index] ?? 0] ?? 'weekday.0'
}

/** One headline number. */
function Metric({ caption, value, hint }: { caption: string; value: string; hint: string }): ReactNode {
  return (
    <article className={css.metric}>
      <span className={css.metricCaption}>{caption}</span>
      <strong className={css.metricValue}>{value}</strong>
      <span className={css.metricHint}>{hint}</span>
    </article>
  )
}