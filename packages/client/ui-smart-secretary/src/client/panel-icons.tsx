/** Sidebar icons of the Smart Secretary panels. */

import type { ReactNode } from 'react'
import {
  IconAgentPresetOutlineRegular,
  IconDataOutlineRegular,
  IconFlatListOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'

/** Sidebar entry icon of the digital-employee library. */
export function ExpertsPanelIcon({ size }: PropsRuntime<'sidebar.panellist'>): ReactNode {
  return <IconAgentPresetOutlineRegular size={size} />
}

/** Sidebar entry icon of the usage dashboard. */
export function DashboardPanelIcon({ size }: PropsRuntime<'sidebar.panellist'>): ReactNode {
  return <IconDataOutlineRegular size={size} />
}

/** Sidebar entry icon of the personal apps page. */
export function AppsPanelIcon({ size }: PropsRuntime<'sidebar.panellist'>): ReactNode {
  return <IconFlatListOutlineRegular size={size} />
}