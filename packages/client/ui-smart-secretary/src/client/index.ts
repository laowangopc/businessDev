/**
 * Smart Secretary, browser half: global panels — the digital-employee library,
 * the usage dashboard, and the personal apps list — each with its own sidebar
 * entry. They are ordinary panels beside the Harness's own; the native
 * Conversation view is untouched and still the default surface, and every panel
 * can hand the reader back to it.
 */

import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { SmartSecretaryKey } from './locales.ts'

export { apply, inject } from './apply.ts'
export { PANEL_IDS } from './contract/panel.ts'
export { NS } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Smart Secretary panel copy. */
    'smartSecretary': SmartSecretaryKey
  }
}