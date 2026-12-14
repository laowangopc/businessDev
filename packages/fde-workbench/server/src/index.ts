import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { resolveWorkbenchMode } from '@deepseek-ai/dsh-fde-workbench-core'
import { createDefaultFdeContext, createFdeRequestHandler } from './router.ts'

export * from './router.ts'
export * from './http.ts'

export const name = 'fde-workbench-server'
export const inject = ['webServer'] as const

export function apply(ctx: Context): void {
  const mode = resolveWorkbenchMode()
  if (mode === 'secretary') {
    ctx.logger.info('fde-workbench-server: DSH_WORKBENCH_MODE=secretary, skipping /api/fde routes')
    return
  }

  const fde = createDefaultFdeContext({ mode })
  const handler = createFdeRequestHandler(fde)

  const disposeRoute = ctx.webServer.register({
    kind: 'prefix',
    path: '/api/fde',
    handler,
  })

  ctx.effect(() => () => {
    disposeRoute()
    fde.store.close()
  }, 'fde-workbench-server: dispose route and sqlite')

  ctx.logger.info(`fde-workbench-server: mounted /api/fde/* (mode=${mode})`)
}
