/**
 * The blank-session Hero of this product: the workbench title block with its
 * two shortcut cards, or the greeting of the digital employee the reader just
 * used. Both live above the shared composer card — see `hero-mode.ts`.
 */

import type { ReactNode } from 'react'
import clsx from 'clsx'
import { IconCheckOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { RISK_ALERTS, SCHEDULE, type RiskLevel } from '../demo-data.ts'
import type { PanelFace } from '../contract/panel.ts'
import { usePlainHero } from '../hero-mode.ts'
import { NS, type SmartSecretaryKey } from '../locales.ts'
import css from './WorkbenchHero.module.css'

/** The two shortcut illustrations, served from the web shell's public directory. */
const CARD_IMAGES = {
  schedule: '/smart-secretary/hero-schedule.png',
  alerts: '/smart-secretary/hero-alert.png',
} as const

/** Locale key of each severity tag. */
const LEVEL_KEYS: Readonly<Record<RiskLevel, SmartSecretaryKey>> = {
  high: 'hero.alerts.level.high',
  medium: 'hero.alerts.level.medium',
  low: 'hero.alerts.level.low',
}

/** Tag style of each severity, named by the stylesheet's `level*` rules. */
const LEVEL_CLASSES: Readonly<Record<RiskLevel, string | undefined>> = {
  high: css.levelHigh,
  medium: css.levelMedium,
  low: css.levelLow,
}

/** Full props of the workbench Hero occupant. */
export type WorkbenchHeroProps =
  PropsRuntime<'conversation.hero.frame'>
  & InjectFace<PanelFace>
  & PropsLocale<typeof NS>
  & {
    children?: ReactNode
    onQuickPrompt?: (prompt: string) => void
  }

/**
 * Render the workbench, or the digital employee's greeting while the current
 * blank Session was opened from one.
 * @param props - the Hero owner share, this plugin's dictionary, and actions.
 * @returns the Hero content element.
 */
export function WorkbenchHero(props: WorkbenchHeroProps): ReactNode {
  const { t, hero, children, onQuickPrompt } = props
  const greeting = usePlainHero(undefined)

  if (!hero) return children

  if (greeting !== null) {
    return (
      <>
        <div className={css.hero}>
          <div className={css.title}>
            <h1 className={css.heading}>{greeting.name}</h1>
            <p className={css.intro}>{t('hero.greeting')}</p>
          </div>
        </div>
        {children}
      </>
    )
  }
  return (
    <>
      <div className={css.hero}>
      <div className={css.title}>
        <h1 className={css.heading}>{t('hero.title')}</h1>
        <p className={css.intro}>{t('hero.intro')}</p>
      </div>

      <div className={css.grid}>
        <Card
          tone="blue"
          image={CARD_IMAGES.schedule}
          title={t('hero.schedule.title')}
          subtitle={t('hero.schedule.subtitle')}
        >
          {SCHEDULE.map(entry => {
            const content = (
              <>
                <span className={css.scheduleMark} aria-hidden="true">
                  <IconCheckOutlineRegular size={13} />
                </span>
                <span className={css.rowText}>
                  <b className={css.rowTitle}>{entry.title}</b>
                  <small className={css.rowNote}>{entry.detail}</small>
                </span>
                <em className={css.rowAction}>
                  {t(entry.arranged ? 'hero.schedule.arranged' : 'hero.schedule.pending')}
                </em>
              </>
            )
            return (
              <li key={entry.title} className={css.rowItem}>
                {onQuickPrompt ? (
                  <button
                    type="button"
                    className={css.rowBtn}
                    onClick={() => onQuickPrompt(`请帮我梳理「${entry.title}」（${entry.detail}）的议程准备清单与关键风险点`)}
                  >
                    {content}
                  </button>
                ) : (
                  <div className={css.row}>{content}</div>
                )}
              </li>
            )
          })}
        </Card>

        <Card
          tone="red"
          image={CARD_IMAGES.alerts}
          title={t('hero.alerts.title')}
          subtitle={t('hero.alerts.subtitle')}
        >
          {RISK_ALERTS.map(alert => {
            const content = (
              <>
                <span className={clsx(css.levelTag, LEVEL_CLASSES[alert.level])}>
                  {t(LEVEL_KEYS[alert.level])}
                </span>
                <span className={css.rowText}>
                  <b className={css.rowTitle}>{alert.title}</b>
                  <small className={css.rowNote}>{alert.subject}</small>
                </span>
                <em className={css.rowAction}>{alert.raisedAt}</em>
              </>
            )
            return (
              <li key={alert.title} className={css.rowItem}>
                {onQuickPrompt ? (
                  <button
                    type="button"
                    className={css.rowBtn}
                    onClick={() => onQuickPrompt(`请优先研判风险预警「${alert.title}」（对象：${alert.subject}），并生成核查与处置建议`)}
                  >
                    {content}
                  </button>
                ) : (
                  <div className={css.row}>{content}</div>
                )}
              </li>
            )
          })}
        </Card>
      </div>
      </div>
      {children}
    </>
  )
}

/** One shortcut card: heading, illustration, and its rows. */
function Card({ tone, image, title, subtitle, children }: {
  tone: 'blue' | 'red'
  image: string
  title: string
  subtitle: string
  children: ReactNode
}): ReactNode {
  return (
    <article className={`${css.card} ${css[tone]}`}>
      <div className={css.cardHead}>
        <h2 className={css.cardTitle}>{title}</h2>
        <p className={css.cardSubtitle}>{subtitle}</p>
      </div>
      <img className={css.cardImage} src={image} alt="" />
      <ul className={css.list}>{children}</ul>
    </article>
  )
}