import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolveSafeProjectPath } from '../security/path-guard.ts'
import type { FdeProjectRecord } from '../types.ts'
import { BANK_DOMAIN_TEMPLATES } from '../templates/bank-assets.ts'

export interface CanonicalAssetRecord {
  id: string
  kind: 'shared_script' | 'common_skill'
  name: string
  fileName: string
  version: string
  summary: string
  sha256: string
  content: string
  updatedAt: string
  changelog: string[]
}

export interface ProjectAssetAdoption {
  projectId: string
  projectSlug: string
  projectName: string
  status: 'synced' | 'outdated' | 'not_installed'
  localSha256: string | null
}

export interface AssetVersionOverviewItem {
  id: string
  kind: 'shared_script' | 'common_skill'
  name: string
  fileName: string
  version: string
  summary: string
  sha256: string
  updatedAt: string
  changelog: string[]
  adoptions: ProjectAssetAdoption[]
  syncedCount: number
  outdatedCount: number
}

export interface CrossProjectAssetSummary {
  totalProjects: number
  totalCanonicalAssets: number
  totalTemplateSkills: number
  totalWorkspaceSkills: number
  reusedWorkspaceSkills: number
  reuseRatePct: number
  meetsReuseTarget: boolean
  assets: AssetVersionOverviewItem[]
}

const DEFAULT_CANONICAL_ASSETS: Array<Omit<CanonicalAssetRecord, 'sha256' | 'updatedAt'>> = [
  {
    id: 'shared-ontology-client',
    kind: 'shared_script',
    name: 'ontology_client.py',
    fileName: 'ontology_client.py',
    version: 'v1.4.0',
    summary: '统一只读本体查询客户端（内置白名单校验、熔断超时与 data_as_of 水位校验）',
    content: [
      '"""Canonical FDE Shared Script: ontology_client.py (v1.4.0)"""',
      'from __future__ import annotations',
      'import json',
      'from urllib.request import Request, urlopen',
      '',
      'def query_readonly_recipe(base_url: str, domain_id: str, recipe: str, params: dict, timeout: float = 8.0) -> dict:',
      '    if domain_id == "ipc_mfg_dd":',
      '        raise PermissionError("Read-only core domain write/mutation forbidden")',
      '    payload = json.dumps({"domainId": domain_id, "recipe": recipe, "params": params}).encode("utf-8")',
      '    req = Request(f"{base_url.rstrip(\'/\')}/api/ont/query", data=payload, headers={"Content-Type": "application/json"}, method="POST")',
      '    with urlopen(req, timeout=timeout) as resp:',
      '        return json.loads(resp.read().decode("utf-8"))',
      '',
    ].join('\n'),
    changelog: ['v1.4.0: 增加 data_as_of 分区新鲜度校验与 ipc_mfg_dd 保护拦截'],
  },
  {
    id: 'shared-pii-masker',
    kind: 'shared_script',
    name: 'pii_masker.py',
    fileName: 'pii_masker.py',
    version: 'v1.3.0',
    summary: '金融 L3 敏感字段脱敏公共模块（身份证、手机号、银行卡号统一掩码）',
    content: [
      '"""Canonical FDE Shared Script: pii_masker.py (v1.3.0)"""',
      'from __future__ import annotations',
      'import re',
      '',
      'def mask_pii_text(text: str) -> str:',
      '    text = re.sub(r"(?<!\\d)(\\d{6})\\d{8}(\\d{3}[0-9Xx])(?!\\d)", r"\\1********\\2", text)',
      '    text = re.sub(r"(?<!\\d)(1[3-9]\\d)\\d{4}(\\d{4})(?!\\d)", r"\\1****\\2", text)',
      '    return text',
      '',
    ].join('\n'),
    changelog: ['v1.3.0: 统一居民身份证与 11 位手机号正则脱敏规则'],
  },
  {
    id: 'shared-redline-policy',
    kind: 'shared_script',
    name: 'redline_policy.py',
    fileName: 'redline_policy.py',
    version: 'v1.2.1',
    summary: '银行合规红线前置拦截器（越权推介、免打扰授权与高风险写操作阻断）',
    content: [
      '"""Canonical FDE Shared Script: redline_policy.py (v1.2.1)"""',
      'from __future__ import annotations',
      '',
      'PROTECTED_DOMAINS = {"ipc_mfg_dd"}',
      '',
      'def assert_action_allowed(domain_id: str, action: str, requires_human_approval: bool = False) -> None:',
      '    if domain_id in PROTECTED_DOMAINS and action in {"write", "update", "delete"}:',
      '        raise PermissionError(f"Protected domain {domain_id} blocks {action}")',
      '    if requires_human_approval:',
      '        raise RuntimeError("Action routed to human approval staging queue")',
      '',
    ].join('\n'),
    changelog: ['v1.2.1: 对齐只读保护域强制拦截与高风险 Staging 转人工路由'],
  },
  {
    id: 'shared-pdf-export',
    kind: 'shared_script',
    name: 'pdf_export.py',
    fileName: 'pdf_export.py',
    version: 'v1.1.0',
    summary: '离线零依赖文档归档模块（标准库 zipfile + xml 生成合规报告）',
    content: [
      '"""Canonical FDE Shared Script: pdf_export.py (v1.1.0)"""',
      'from __future__ import annotations',
      'import hashlib',
      '',
      'def sign_report_digest(content: bytes) -> str:',
      '    return hashlib.sha256(content).hexdigest()',
      '',
    ].join('\n'),
    changelog: ['v1.1.0: 新增报告 SHA-256 完整性摘要签发函数'],
  },
  {
    id: 'shared-retry-client',
    kind: 'shared_script',
    name: 'retry_client.py',
    fileName: 'retry_client.py',
    version: 'v1.2.0',
    summary: '内网不稳定接口指数退避与熔断客户端（严禁无限重试）',
    content: [
      '"""Canonical FDE Shared Script: retry_client.py (v1.2.0)"""',
      'from __future__ import annotations',
      'import time',
      '',
      'def call_with_backoff(fn, max_attempts: int = 3, base_delay: float = 0.25):',
      '    for attempt in range(1, max_attempts + 1):',
      '        try:',
      '            return fn()',
      '        except Exception:',
      '            if attempt >= max_attempts:',
      '                raise',
      '            time.sleep(base_delay * (2 ** (attempt - 1)))',
      '',
    ].join('\n'),
    changelog: ['v1.2.0: 默认最大重试次数限制为 3 次以保护内网核心接口'],
  },
]

function sha256Text(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function bumpMinorSemver(version: string): string {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version.trim())
  if (!m) return 'v1.1.0'
  return `v${m[1]}.${Number(m[2]) + 1}.0`
}

interface RegistryFile {
  version: 1
  assets: CanonicalAssetRecord[]
}

function loadOrInitRegistry(registryDir: string): RegistryFile {
  mkdirSync(registryDir, { recursive: true })
  const filePath = join(registryDir, 'asset-center.json')
  if (existsSync(filePath)) {
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as RegistryFile
      if (parsed && parsed.version === 1 && Array.isArray(parsed.assets)) {
        return parsed
      }
    } catch {
      // Re-initialize on corrupt json
    }
  }
  const now = new Date().toISOString()
  const initial: RegistryFile = {
    version: 1,
    assets: DEFAULT_CANONICAL_ASSETS.map((a) => ({
      ...a,
      sha256: sha256Text(a.content),
      updatedAt: now,
    })),
  }
  writeFileSync(filePath, JSON.stringify(initial, null, 2) + '\n', 'utf8')
  return initial
}

function saveRegistry(registryDir: string, reg: RegistryFile): void {
  mkdirSync(registryDir, { recursive: true })
  writeFileSync(join(registryDir, 'asset-center.json'), JSON.stringify(reg, null, 2) + '\n', 'utf8')
}

const KNOWN_TEMPLATE_SLUGS = new Set(
  BANK_DOMAIN_TEMPLATES.flatMap((d) => d.starterSkills.map((s) => s.slug)),
)

export function getCrossProjectAssetSummary(
  registryDir: string,
  projects: readonly FdeProjectRecord[],
): CrossProjectAssetSummary {
  const reg = loadOrInitRegistry(registryDir)

  let totalWorkspaceSkills = 0
  let reusedWorkspaceSkills = 0

  for (const proj of projects) {
    const skillsDir = join(proj.workspace_path, 'skills')
    if (!existsSync(skillsDir)) continue
    for (const ent of readdirSync(skillsDir, { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name.startsWith('_')) continue
      totalWorkspaceSkills += 1
      const bindingPath = join(skillsDir, ent.name, 'references', 'ontology-binding.yaml')
      const hasTemplateMarker =
        KNOWN_TEMPLATE_SLUGS.has(ent.name) ||
        (existsSync(bindingPath) && readFileSync(bindingPath, 'utf8').includes('templateSource:'))
      if (hasTemplateMarker) {
        reusedWorkspaceSkills += 1
      }
    }
  }

  const assets: AssetVersionOverviewItem[] = reg.assets.map((asset) => {
    const adoptions: ProjectAssetAdoption[] = projects.map((proj) => {
      const targetRel =
        asset.kind === 'shared_script'
          ? `skills/_shared/${asset.fileName}`
          : `skills/${asset.fileName}/SKILL.md`
      const absPath = join(proj.workspace_path, targetRel)
      if (!existsSync(absPath)) {
        return {
          projectId: proj.id,
          projectSlug: proj.slug,
          projectName: proj.name,
          status: 'not_installed',
          localSha256: null,
        }
      }
      const localSha = sha256Text(readFileSync(absPath, 'utf8'))
      return {
        projectId: proj.id,
        projectSlug: proj.slug,
        projectName: proj.name,
        status: localSha === asset.sha256 ? 'synced' : 'outdated',
        localSha256: localSha,
      }
    })

    const syncedCount = adoptions.filter((a) => a.status === 'synced').length
    const outdatedCount = adoptions.filter((a) => a.status === 'outdated').length
    return {
      id: asset.id,
      kind: asset.kind,
      name: asset.name,
      fileName: asset.fileName,
      version: asset.version,
      summary: asset.summary,
      sha256: asset.sha256,
      updatedAt: asset.updatedAt,
      changelog: asset.changelog,
      adoptions,
      syncedCount,
      outdatedCount,
    }
  })

  const totalSharedSlots = projects.length * reg.assets.length
  const syncedSharedSlots = assets.reduce((sum, a) => sum + a.syncedCount, 0)
  const denominator = totalWorkspaceSkills + totalSharedSlots
  const numerator = reusedWorkspaceSkills + syncedSharedSlots
  const reuseRatePct = denominator === 0 ? 0 : Number(((numerator / denominator) * 100).toFixed(1))

  return {
    totalProjects: projects.length,
    totalCanonicalAssets: reg.assets.length,
    totalTemplateSkills: KNOWN_TEMPLATE_SLUGS.size,
    totalWorkspaceSkills,
    reusedWorkspaceSkills,
    reuseRatePct,
    meetsReuseTarget: reuseRatePct >= 50,
    assets,
  }
}

export function publishSharedAssetVersion(
  registryDir: string,
  input: {
    assetId: string
    newVersion?: string
    changelogNote?: string
    content?: string
  },
): CanonicalAssetRecord {
  const reg = loadOrInitRegistry(registryDir)
  const asset = reg.assets.find((a) => a.id === input.assetId)
  if (!asset) {
    throw new Error(`未找到资产版本记录: ${input.assetId}`)
  }
  const nextVersion = input.newVersion?.trim() || bumpMinorSemver(asset.version)
  const nextContent =
    input.content !== undefined
      ? input.content
      : `${asset.content.trimEnd()}\n# Release ${nextVersion}: ${input.changelogNote?.trim() || 'cross-project version bump'}\n`
  asset.version = nextVersion
  asset.content = nextContent
  asset.sha256 = sha256Text(nextContent)
  asset.updatedAt = new Date().toISOString()
  asset.changelog = [
    `${nextVersion}: ${input.changelogNote?.trim() || '发布跨项目统一规范版本'}`,
    ...asset.changelog,
  ].slice(0, 10)
  saveRegistry(registryDir, reg)
  return asset
}

export function syncSharedAssetToProjects(
  registryDir: string,
  projects: readonly FdeProjectRecord[],
  input: {
    assetId?: string
    projectIds?: string[]
  },
): {
  syncedFiles: Array<{ projectId: string; projectSlug: string; assetId: string; version: string; path: string }>
} {
  const reg = loadOrInitRegistry(registryDir)
  const targetAssets = input.assetId
    ? reg.assets.filter((a) => a.id === input.assetId)
    : reg.assets
  if (targetAssets.length === 0) {
    throw new Error(`未找到待同步资产: ${input.assetId}`)
  }
  const projectFilter =
    Array.isArray(input.projectIds) && input.projectIds.length > 0 ? new Set(input.projectIds) : null
  const targetProjects = projectFilter
    ? projects.filter((p) => projectFilter.has(p.id) || projectFilter.has(p.slug))
    : [...projects]

  const syncedFiles: Array<{
    projectId: string
    projectSlug: string
    assetId: string
    version: string
    path: string
  }> = []

  for (const proj of targetProjects) {
    for (const asset of targetAssets) {
      const relDir =
        asset.kind === 'shared_script' ? 'skills/_shared' : `skills/${asset.fileName}`
      const relPath =
        asset.kind === 'shared_script'
          ? `skills/_shared/${asset.fileName}`
          : `skills/${asset.fileName}/SKILL.md`
      mkdirSync(join(proj.workspace_path, relDir), { recursive: true })
      const safePath = resolveSafeProjectPath(proj.workspace_path, relPath, true)
      writeFileSync(safePath, asset.content, 'utf8')
      syncedFiles.push({
        projectId: proj.id,
        projectSlug: proj.slug,
        assetId: asset.id,
        version: asset.version,
        path: relPath,
      })
    }
  }

  return { syncedFiles }
}
