import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  Search,
  Send,
  Shield,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react'
import type { LlmProfileRecord, ProjectRecord } from '../studio-api/fde.ts'
import type { StudioLocaleCode } from './StudioModal.tsx'
import type { FdeCopy } from './i18n.ts'
import { CLIENT_ROLES, CLIENT_ROLE_LIST, type FdeUserRole } from './rbac-client.ts'
import { BENCHMARK_CASES, WAREHOUSE_DATASETS, type FdePageId } from './studio-data.ts'

export interface FdeHeaderProps {
  locale: StudioLocaleCode
  copy: FdeCopy
  activePage: FdePageId
  activeRole: FdeUserRole
  projects: readonly ProjectRecord[]
  profiles: readonly LlmProfileRecord[]
  activeProject: ProjectRecord | null
  onSelectProject: (project: ProjectRecord) => void
  onSelectRole: (role: FdeUserRole) => void
  onNavigate: (page: FdePageId) => void
  onPrimaryAction: () => void
}

interface SearchHit {
  id: string
  categoryZh: string
  categoryEn: string
  title: string
  subtitle: string
  page: FdePageId
  project?: ProjectRecord
}

export function FdeHeader({
  locale,
  copy,
  activePage,
  activeRole,
  projects,
  profiles,
  activeProject,
  onSelectProject,
  onSelectRole,
  onNavigate,
  onPrimaryAction,
}: FdeHeaderProps): ReactNode {
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [roleMenuOpen, setRoleMenuOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)

  const dropdownRef = useRef<HTMLDivElement | null>(null)
  const roleRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node
      if (dropdownRef.current && !dropdownRef.current.contains(target)) setDropdownOpen(false)
      if (roleRef.current && !roleRef.current.contains(target)) setRoleMenuOpen(false)
      if (searchRef.current && !searchRef.current.contains(target)) setSearchOpen(false)
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDropdownOpen(false)
        setRoleMenuOpen(false)
        setSearchOpen(false)
      }
    }
    window.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('keydown', handleKey)
    }
  }, [])

  const searchHits = useMemo<SearchHit[]>(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return []
    const hits: SearchHit[] = []

    for (const proj of projects) {
      if (
        proj.name.toLowerCase().includes(q) ||
        proj.slug.toLowerCase().includes(q) ||
        proj.active_branch.toLowerCase().includes(q)
      ) {
        hits.push({
          id: `proj-${proj.id}`,
          categoryZh: '项目',
          categoryEn: 'Project',
          title: proj.name,
          subtitle: `${proj.slug} · ${proj.active_branch}`,
          page: 'projects',
          project: proj,
        })
      }
    }

    for (const prof of profiles) {
      if (
        prof.name.toLowerCase().includes(q) ||
        prof.model_name.toLowerCase().includes(q) ||
        prof.role.toLowerCase().includes(q)
      ) {
        hits.push({
          id: `llm-${prof.id}`,
          categoryZh: '行内模型',
          categoryEn: 'Model',
          title: prof.name,
          subtitle: `${prof.model_name} · ${prof.role}`,
          page: 'projects',
        })
      }
    }

    for (const ds of Object.values(WAREHOUSE_DATASETS)) {
      if (ds.protectedDomain.toLowerCase().includes(q) || ds.id.toLowerCase().includes(q)) {
        hits.push({
          id: `ont-${ds.id}`,
          categoryZh: '数据对象',
          categoryEn: 'Data Object',
          title: ds.label,
          subtitle: `核心只读区: ${ds.protectedDomain}`,
          page: 'ontology',
        })
      }
      for (const rule of ds.rules) {
        if (
          rule.ruleId.toLowerCase().includes(q) ||
          rule.descriptionZh.toLowerCase().includes(q) ||
          rule.sample.toLowerCase().includes(q)
        ) {
          hits.push({
            id: `rule-${ds.id}-${rule.ruleId}`,
            categoryZh: '业务规则',
            categoryEn: 'Rule',
            title: `${rule.ruleId} (${rule.result})`,
            subtitle: locale === 'zh' ? rule.descriptionZh : rule.descriptionEn,
            page: 'ontology',
          })
        }
      }
    }

    for (const c of BENCHMARK_CASES) {
      if (
        c.id.toLowerCase().includes(q) ||
        c.queryZh.toLowerCase().includes(q) ||
        c.queryEn.toLowerCase().includes(q)
      ) {
        hits.push({
          id: `case-${c.id}`,
          categoryZh: '评测案例',
          categoryEn: 'Eval Case',
          title: `${c.id} · ${locale === 'zh' ? c.queryZh : c.queryEn}`,
          subtitle: `${c.expected} → ${c.actual}`,
          page: 'eval',
        })
      }
    }

    if ('bomp65'.includes(q) || 'openapi'.includes(q) || 'ipc_mfg_dd'.includes(q) || 'dify'.includes(q)) {
      hits.push({
        id: 'adapter-platform',
        categoryZh: '平台对接',
        categoryEn: 'Platform',
        title: 'BOMP 6.5 / Dify / 自定义接口与只读区防误写保护',
        subtitle: '核心只读区 (ipc_mfg_dd) 自动防误写拦截与多环境发布',
        page: 'platform',
      })
    }

    return hits.slice(0, 8)
  }, [locale, profiles, projects, searchQuery])

  const projectLabel = activeProject
    ? `${activeProject.name} · ${activeProject.active_branch}`
    : locale === 'zh'
      ? '选择项目'
      : 'Select project'

  const currentRoleInfo = CLIENT_ROLES[activeRole]

  return (
    <header className="fde-top-header z-20 flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-5 lg:sticky lg:top-0 lg:flex-nowrap lg:gap-4">
      {/* Zone 1: Page title (desktop) + interactive project selector */}
      <div className="flex min-w-0 items-center gap-2.5">
        <h1 className="hidden truncate text-[17px] font-bold tracking-tight text-slate-900 lg:block lg:text-[18px]">
          {copy.pageTitle[activePage]}
        </h1>
        <span className="hidden text-slate-300 lg:inline" aria-hidden="true">
          /
        </span>
        <div className="relative" ref={dropdownRef}>
          <button
            type="button"
            aria-haspopup="listbox"
            aria-expanded={dropdownOpen}
            aria-label={copy.switchProject}
            onClick={() => setDropdownOpen((v) => !v)}
            className="flex max-w-[190px] sm:max-w-[230px] items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[12.5px] font-medium text-slate-800 transition-colors hover:border-slate-300 hover:bg-white focus-visible:outline-2 focus-visible:outline-blue-600 cursor-pointer"
          >
            <span className="truncate">{projectLabel}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform ${
                dropdownOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {dropdownOpen && (
            <div
              role="listbox"
              aria-label={copy.switchProject}
              className="fde-popover-enter absolute left-0 z-40 mt-2 w-64 rounded-xl border border-slate-200/80 bg-white/96 p-1.5 backdrop-blur-md"
            >
              {projects.map((proj) => {
                const selected = activeProject?.id === proj.id
                return (
                  <button
                    key={proj.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      onSelectProject(proj)
                      setDropdownOpen(false)
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] transition-colors cursor-pointer ${
                      selected
                        ? 'bg-blue-50 font-semibold text-blue-700'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="truncate">
                      {proj.name}{' '}
                      <span className="font-mono text-[11px] text-slate-400">
                        · {proj.active_branch}
                      </span>
                    </span>
                    {selected && <Check className="h-3.5 w-3.5 shrink-0 text-blue-600" />}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* Zone 2: Global Search Input (anchored cleanly in center lane) */}
      <div className="relative mx-auto hidden w-full max-w-md flex-1 md:block" ref={searchRef}>
        <div className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value)
              setSearchOpen(true)
            }}
            placeholder={
              locale === 'zh'
                ? '搜索项目、行内模型、业务规则、只读数据区或评测案例...'
                : 'Search projects, models, business rules, read-only zones, or eval cases...'
            }
            aria-label={locale === 'zh' ? '全局搜索' : 'Global search'}
            className="h-8.5 w-full rounded-lg border border-slate-200 bg-slate-50/80 pl-8.5 pr-7 text-[12.5px] text-slate-800 placeholder:text-slate-400 transition-colors focus:border-blue-500 focus:bg-white focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              aria-label={locale === 'zh' ? '清空检索' : 'Clear search'}
              onClick={() => {
                setSearchQuery('')
                setSearchOpen(false)
              }}
              className="absolute right-2 rounded p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        {searchOpen && searchQuery.trim().length > 0 ? (
          <div
            role="region"
            aria-label={locale === 'zh' ? '检索结果' : 'Search results'}
            className="fde-popover-enter absolute left-0 right-0 z-40 mt-2 overflow-hidden rounded-xl border border-slate-200/90 bg-white/98 p-1.5 backdrop-blur-md"
          >
            {searchHits.length === 0 ? (
              <div className="px-3 py-4 text-center text-[12.5px] text-slate-500">
                {locale === 'zh' ? '未找到匹配的项目、规则或案例' : 'No matching items found'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {searchHits.map((hit) => (
                  <button
                    key={hit.id}
                    type="button"
                    onClick={() => {
                      if (hit.project) onSelectProject(hit.project)
                      onNavigate(hit.page)
                      setSearchOpen(false)
                      setSearchQuery('')
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-blue-50/70 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[12.5px] font-semibold text-slate-900">
                        {hit.title}
                      </div>
                      <div className="truncate font-mono text-[11px] text-slate-500">
                        {hit.subtitle}
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] font-medium text-blue-700">
                      {locale === 'zh' ? hit.categoryZh : hit.categoryEn}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* Zone 3: Air-Gapped Status + 5-Role RBAC User Menu + Single Primary Action */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div
          className="hidden items-center gap-1.5 text-[12px] font-medium text-emerald-700 xl:inline-flex"
          title={
            locale === 'zh'
              ? '行内离线安全模式：不访问任何外部网络，数据与密钥均保存在行内本地加密存储'
              : 'Intranet offline security mode: zero external requests, encrypted local storage'
          }
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap">{locale === 'zh' ? '行内离线安全模式' : 'Intranet Offline'}</span>
        </div>

        <span className="hidden h-4 w-px bg-slate-200 xl:inline-block" aria-hidden="true" />

        {/* 5-Role Permission Menu */}
        <div className="relative" ref={roleRef}>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={roleMenuOpen}
            aria-label={locale === 'zh' ? '切换岗位权限视图' : 'Switch role view'}
            onClick={() => setRoleMenuOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition-colors cursor-pointer ${
              currentRoleInfo.readOnly
                ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100/80'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            {currentRoleInfo.readOnly ? (
              <Shield className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
            ) : (
              <UserCheck className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
            )}
            <span className="whitespace-nowrap">
              {locale === 'zh' ? currentRoleInfo.labelZh : currentRoleInfo.labelEn}
            </span>
            <ChevronDown
              className={`h-3 w-3 text-slate-400 transition-transform ${
                roleMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {roleMenuOpen ? (
            <div
              role="menu"
              aria-label={locale === 'zh' ? '岗位权限视图切换' : 'Role View Switcher'}
              className="fde-popover-enter absolute right-0 z-40 mt-2 w-80 rounded-xl border border-slate-200/90 bg-white/98 p-2 backdrop-blur-md"
            >
              <div className="border-b border-slate-100 px-2.5 pb-2 pt-1">
                <div className="text-[12px] font-bold text-slate-900">
                  {locale === 'zh' ? '岗位权限视图切换' : 'Role & Access Views'}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  {locale === 'zh'
                    ? '按岗位自动分配操作权限，切换后页面与服务校验即时生效'
                    : 'Permissions follow your business role across UI and server checks'}
                </div>
              </div>
              <div className="mt-1 space-y-0.5">
                {CLIENT_ROLE_LIST.map((role) => {
                  const selected = role.id === activeRole
                  return (
                    <button
                      key={role.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => {
                        onSelectRole(role.id)
                        setRoleMenuOpen(false)
                      }}
                      className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-blue-50 text-blue-900'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[12.5px] font-semibold">
                          <span>{locale === 'zh' ? role.labelZh : role.labelEn}</span>
                          <span className="font-mono text-[10.5px] font-normal text-slate-500">
                            · {locale === 'zh' ? role.badgeZh : role.badgeEn}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                          {locale === 'zh' ? role.descZh : role.descEn}
                        </p>
                      </div>
                      {selected ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" /> : null}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onPrimaryAction}
          className="group inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-blue-200/90 bg-blue-50/75 px-3 text-[12.5px] font-semibold text-blue-700 whitespace-nowrap shrink-0 transition-colors hover:border-blue-300 hover:bg-blue-100/80 cursor-pointer"
        >
          {activePage === 'eval' ? (
            <Send className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
          ) : null}
          <span>{copy.pageCta[activePage]}</span>
          {activePage !== 'eval' ? (
            <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
          ) : null}
        </button>
      </div>
    </header>
  )
}
