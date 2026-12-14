import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { resolveWorkbenchMode } from '@deepseek-ai/dsh-fde-workbench-core'
import { createDshCordisHostBridge, type WeakCordisContextLike } from './dsh-bridge/index.ts'
import { createDefaultFdeContext, createFdeRequestHandler } from './router.ts'

export * from './router.ts'
export * from './http.ts'
export * from './dsh-bridge/index.ts'

export const name = 'fde-workbench-server'
// Upgrade-safety invariant: ONLY hard-inject 'webServer'.
// Optional DSH services (sessionController, mcpManager, messageFeedback) are
// dynamically weak-probed inside dsh-bridge with graceful degradation.
export const inject = ['webServer'] as const

export function apply(ctx: Context): void {
  const mode = resolveWorkbenchMode()
  if (mode === 'secretary') {
    ctx.logger.info('fde-workbench-server: DSH_WORKBENCH_MODE=secretary, skipping /api/fde routes')
    return
  }

  const dshHome = process.env.DSH_HOME ?? join(process.cwd(), '.dsh-home')
  const dataDir = process.env.FDE_DATA_DIR?.trim() || join(dshHome, 'fde-workbench')
  const hostBridge = createDshCordisHostBridge(ctx as unknown as WeakCordisContextLike, {
    dataDir,
    dshHome,
  })
  const fde = createDefaultFdeContext({ dataDir, mode, hostBridge })
  const handler = createFdeRequestHandler(fde)

  const disposeFeedback = hostBridge.subscribeMessageFeedback?.((ev) => {
    if (ev.rating === 'up' || ev.rating === 'positive') return
    const targetProject =
      (ev.projectId ? fde.store.getProject(ev.projectId) : null) ?? fde.store.listProjects()[0]
    if (!targetProject) return
    const traceRef = ev.traceId ?? ev.messageId ?? ev.sessionId ?? null
    fde.store.createStagingDiff({
      projectId: targetProject.id,
      agentSlug: targetProject.slug,
      skillSlug: ev.skillSlug ?? null,
      originalDraft: {
        source: 'dsh_message_feedback',
        traceId: traceRef,
        sessionId: ev.sessionId ?? null,
        messageId: ev.messageId ?? null,
        question: ev.question ?? '来自 DSH 对话反馈的问题',
        aiOutput: ev.aiOutput ?? '业务人员对回复给出了点踩反馈',
      },
      humanEdited: {
        expectedCorrection: ev.expectedCorrection ?? ev.reason ?? '待 FDE 复核并补充准确业务口径',
        reason: ev.reason ?? '用户点踩反馈',
        reviewerId: ev.reviewerId ?? 'dsh-feedback-stream',
      },
      diffSummary: `[DSH点踩回流]${traceRef ? ` [trace:${traceRef.slice(0, 16)}]` : ''} ${
        ev.reason?.trim() || ev.expectedCorrection?.trim() || '业务人员标记回复待修正'
      }`,
    })
  })

  const disposeRoute = ctx.webServer.register({
    kind: 'prefix',
    path: '/api/fde',
    handler,
  })

  ctx.effect(() => () => {
    disposeFeedback?.()
    disposeRoute()
    fde.store.close()
  }, 'fde-workbench-server: dispose route, feedback stream, and sqlite')

  ctx.logger.info(`fde-workbench-server: mounted /api/fde/* (mode=${mode}, bridge=v1)`)
}
