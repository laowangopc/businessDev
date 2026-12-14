import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { BasePlatformAdapter, type AdapterCapabilities } from './interface.ts'

export interface OfflineBundleAdapterConfig {
  workspacePath: string
  protectedDomains?: string[]
}

export class OfflineBundleAdapter extends BasePlatformAdapter {
  readonly type = 'offline_bundle'
  private readonly workspacePath: string

  constructor(config: OfflineBundleAdapterConfig) {
    super(config.protectedDomains ?? [])
    this.workspacePath = config.workspacePath
  }

  capabilities(): AdapterCapabilities {
    return {
      schemaSync: false,
      skillSync: false,
      toolSync: false,
      agentSync: false,
      chatInvoke: false,
      runMonitor: false,
    }
  }

  async testConnection(): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    return {
      ok: existsSync(this.workspacePath),
      latencyMs: 0,
      message: existsSync(this.workspacePath)
        ? '离线交付包模式就绪（无远端 API 依赖）'
        : `工作区不存在: ${this.workspacePath}`,
    }
  }

  async invokeChat(): Promise<{
    httpStatus: number
    elapsedMs: number
    answer: string
  }> {
    return {
      httpStatus: 501,
      elapsedMs: 0,
      answer: 'OfflineBundleAdapter 不支持在线对话调用，请使用目标平台或导出离线包后手工部署。',
    }
  }

  async exportOfflineBundle(outputDir: string): Promise<{ files: string[]; manifestPath: string }> {
    mkdirSync(outputDir, { recursive: true })
    const copied: string[] = []
    const includeDirs = ['spec', 'ontology', 'skills', 'agents', 'evals']

    const absOutput = resolve(outputDir)
    const copyRecursive = (srcDir: string, dstDir: string): void => {
      if (!existsSync(srcDir)) return
      mkdirSync(dstDir, { recursive: true })
      for (const ent of readdirSync(srcDir, { withFileTypes: true })) {
        if (
          ent.name === '__pycache__' ||
          ent.name === '.git' ||
          ent.name === 'node_modules' ||
          ent.name === 'releases'
        ) {
          continue
        }
        const s = resolve(join(srcDir, ent.name))
        if (s === absOutput || s.startsWith(`${absOutput}${sep}`)) continue
        const d = join(dstDir, ent.name)
        if (ent.isDirectory()) {
          copyRecursive(s, d)
        } else {
          copyFileSync(s, d)
          copied.push(relative(outputDir, d))
        }
      }
    }

    for (const sub of includeDirs) {
      copyRecursive(join(this.workspacePath, sub), join(outputDir, sub))
    }

    const manifestPath = join(outputDir, 'manifest.json')
    writeFileSync(
      manifestPath,
      JSON.stringify(
        {
          format: 'fde-offline-bundle/v1',
          exportedAt: new Date().toISOString(),
          protectedDomains: Array.from(this.protectedDomains),
          fileCount: copied.length,
          files: copied,
        },
        null,
        2,
      ) + '\n',
      'utf8',
    )
    copied.push('manifest.json')
    return { files: copied, manifestPath }
  }
}
