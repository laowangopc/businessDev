/** Shared page shell of the Smart Secretary panels: the heading block and the scrolling body. */

import type { ReactNode } from 'react'
import css from './PanelPage.module.css'

/**
 * Render a panel page: eyebrow, title, and intro on the left, an optional
 * control cluster on the right, then the page body.
 * @param props.eyebrow - localized section label above the title.
 * @param props.heading - localized page title.
 * @param props.intro - localized supporting sentence.
 * @param props.aside - optional right-hand controls (search, actions, timestamp).
 * @param props.children - page body.
 * @returns the page shell.
 */
export function PanelPage({ eyebrow, heading, intro, aside, children }: {
  eyebrow: string
  heading: string
  intro: string
  aside?: ReactNode | undefined
  children: ReactNode
}): ReactNode {
  return (
    <div className={css.page}>
      <header className={css.head}>
        <div className={css.copy}>
          <p className={css.eyebrow}>{eyebrow}</p>
          <h1 className={css.title}>{heading}</h1>
          <p className={css.intro}>{intro}</p>
        </div>
        {aside === undefined ? null : <div className={css.aside}>{aside}</div>}
      </header>
      {children}
    </div>
  )
}