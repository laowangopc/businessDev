/**
 * The digital-employee tag in the composer tool row, after the mode chips.
 *
 * An employee is not a mode and is not picked here: the library is the only
 * way in, so this tag only reports the employee the Session already runs
 * under, and removes it on request. A Session without one renders nothing —
 * a New Session carries no employee at all.
 *
 * It rides this row rather than the ambient strip below the card: that strip
 * centers the statistics pill and the context meter as one group, so a tag
 * there changes place with whatever else the Session publishes, and the card
 * itself grows by the tag's height.
 */

import type { ReactNode } from 'react'
import { IconCloseOutlineRegular, IconUserOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { PanelFace } from '../contract/panel.ts'
import { NS } from '../locales.ts'
import css from './ExpertSeat.module.css'

/** Full props of the employee tag. */
export type ExpertSeatProps =
  PropsRuntime<'conversation.input.left'>
  & PropsLocale<typeof NS>
  & InjectFace<PanelFace>

/**
 * Render the digital employee the current Session runs under.
 * @param props - the composer tool-row seat, this plugin's dictionary, and the catalog face.
 * @returns the tag with its remove action, or nothing without an employee.
 */
export function ExpertSeat({ sessionId, t, experts }: ExpertSeatProps): ReactNode {
  // The employee rides the Session's Agent preset, so the tag reads it back
  // rather than holding a pick of its own.
  const active = experts.useActiveExpert(sessionId)
  if (active === undefined) return null
  const removeLabel = t('hero.expert.remove', { name: active.name })
  return (
    <span className={css.tag}>
      <IconUserOutlineRegular className={css.icon} />
      <span className={css.name}>{active.name}</span>
      <button
        type="button"
        className={css.remove}
        aria-label={removeLabel}
        title={removeLabel}
        onClick={() => { experts.removeExpert(sessionId) }}
      >
        <IconCloseOutlineRegular size={12} />
      </button>
    </span>
  )
}