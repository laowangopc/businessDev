import './fde-studio-tw.css'
import './fde-shell-theme.css'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { FdeLocaleKey } from './locales.ts'

export { apply, inject } from './apply.ts'
export { NS } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    fdeWorkbench: FdeLocaleKey
  }
}
