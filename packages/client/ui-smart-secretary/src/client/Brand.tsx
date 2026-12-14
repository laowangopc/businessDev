/** Smart Secretary occupants of the generic sidebar brand slots. */

import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import css from './Brand.module.css'

/** Logo served from the web shell's public directory. */
const BRAND_LOGO_URL = '/smart-secretary/brand-logo.png'

/** Mark geometry of this product identity, which fills the brand row's height. */
const MARK_SIZE = 32

/**
 * Render the Smart Secretary mark. The row's height is the product identity's
 * own geometry rather than the generic 24px mark hint the slot carries, so the
 * mark fills the row beside the two-line name.
 * @returns the Smart Secretary logo.
 */
export function SmartSecretaryBrandMark() {
  return <img className={css.mark} src={BRAND_LOGO_URL} width={MARK_SIZE} height={MARK_SIZE} alt="" />
}

/**
 * Render the Smart Secretary name with its product tagline.
 * @param props - Locale seat of this plugin's dictionary.
 * @returns the stacked name and tagline.
 */
export function SmartSecretaryBrandName({ t }: PropsRuntime<'sidebar.brand.name'> & PropsLocale<'smartSecretary'>) {
  return (
    <span className={css.name}>
      <span className={css.title}>{t('brand.name')}</span>
      <span className={css.tagline}>{t('brand.tagline')}</span>
    </span>
  )
}
