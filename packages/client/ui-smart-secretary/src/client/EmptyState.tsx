/** Shared empty state of the Smart Secretary panels. */

import type { ReactNode } from 'react'
import css from './EmptyState.module.css'

/**
 * Render an empty state: a short heading, one supporting sentence, and an
 * optional action.
 * @param props.heading - localized empty-state heading.
 * @param props.body - localized supporting sentence.
 * @param props.action - optional call to action.
 * @returns the empty-state block.
 */
export function EmptyState({ heading, body, action }: {
  heading: string
  body: string
  action?: ReactNode | undefined
}): ReactNode {
  return (
    <div className={css.empty}>
      <p className={css.heading}>{heading}</p>
      <p className={css.body}>{body}</p>
      {action === undefined ? null : <div className={css.action}>{action}</div>}
    </div>
  )
}