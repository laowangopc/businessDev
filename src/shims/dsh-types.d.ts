declare module '@deepseek-ai/cordis' {
  export interface Context {
    effect: (fn: () => void | (() => void), label?: string) => void
    locale: {
      register: (ns: string, dicts: Record<string, Record<string, string>>) => () => void
      bind: <K extends string = string>(ns: string) => (key: K, params?: Record<string, string | number>) => string
    }
    slots: {
      inject: (name: string, fn: () => unknown) => void
      register: (...args: unknown[]) => unknown
    }
    layout: {
      selectPanel: (id: string | null) => void
    }
    sessions: {
      list: {
        getSnapshot: () => { ids: string[]; byId: Record<string, { id: string; blank?: boolean; retainedBy: { mainView?: number }; projectionValues?: { agentPreset?: string } }> }
        subscribe: (listener: () => void) => () => void
      }
      create: (opts?: { agentPreset?: string }) => Promise<string>
    }
    uiWorkspace: {
      openSession: (id: string) => void
    }
    remote: {
      agentPresets: {
        list: () => Promise<{ ok: true; value: { presets: Array<{ id: string; isDefault?: boolean }> } } | { ok: false; error: { message: string } }>
        select: (sessionId: string, presetId: string) => Promise<{ ok: true } | { ok: false; error: { message: string } }>
      }
    }
    logger: {
      warn: (msg: string) => void
    }
  }
}

declare module '@deepseek-ai/dsh-client-ui-layout/client' {
  export type MainPanelId = string & { readonly __brand?: 'MainPanelId' }
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  export interface LocaleNamespaceMap {
    smartSecretary: string
    fdeWorkbench: string
  }

  export type SessionIdOf = string

  export type TranslateNS<NS extends keyof LocaleNamespaceMap> = (
    key: LocaleNamespaceMap[NS],
    params?: Record<string, string | number>,
  ) => string

  export interface PropsLocale<NS extends keyof LocaleNamespaceMap> {
    t: TranslateNS<NS>
  }

  export type InjectFace<T> = T

  export type PropsRuntime<Slot extends string> =
    Slot extends 'sidebar.panellist'
      ? { size?: number }
      : Slot extends 'conversation.hero.frame'
        ? { hero: boolean }
        : Slot extends 'main'
          ? {
              useSessions: <R>(selector: (snapshot: { ids: readonly string[] }) => R) => R
            }
          : Record<string, unknown>
}

declare module '@deepseek-ai/dsh-client-ui-session/client' {}
declare module '@deepseek-ai/dsh-client-ui-conversation/client' {}
declare module '@deepseek-ai/dsh-client-ui-sidebar/client' {}
declare module '@deepseek-ai/dsh-client-ui-renderer/client' {}
declare module '@deepseek-ai/dsh-client-locale/client' {}
declare module '@deepseek-ai/dsh-client-ui-workspace/client' {}
declare module '@deepseek-ai/dsh-api-remotes/client' {}
declare module '@deepseek-ai/dsh-api-session-controller/client' {}

declare module '*.module.css' {
  const classes: Record<string, string>
  export default classes
}

declare module '*.css' {}
