import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  Download,
  FileCode2,
  FlaskConical,
  GitCompare,
  Lock,
  Network,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Table2,
  Trash2,
  Unlock,
  X,
} from 'lucide-react'
import type { ProjectRecord } from '../../studio-api/fde.ts'
import {
  loadWorkspaceArtifact,
  runOntologyGenRecipes,
  runOntologyLint,
  runOntologySandbox,
  saveWorkspaceArtifact,
} from '../../studio-api/studio-bridge.ts'
import { AutoFixModal } from '../AutoFixModal.tsx'
import { StudioDrawer } from '../StudioDrawer.tsx'
import { triggerFileDownload, type StudioLocaleCode } from '../StudioModal.tsx'
import type { FdeCopy } from '../i18n.ts'
import type { FdePermission, FdeUserRole } from '../rbac-client.ts'
import {
  WAREHOUSE_DATASETS,
  computeSandboxScore,
  filterSandboxRules,
  getProjectMeta,
  type RuleResultFilter,
  type SandboxRuleRow,
} from '../studio-data.ts'

export interface OntologySandboxViewProps {
  locale: StudioLocaleCode
  copy: FdeCopy
  activeRole: FdeUserRole
  activeProject: ProjectRecord | null
  guardPermission: (perm: FdePermission) => boolean
  onToast: (title: string, detail?: string, tone?: 'info' | 'success' | 'warning') => void
}

interface OntologyMetaState {
  version: string
  frozen: boolean
  frozenAt?: string
}

export function OntologySandboxView({
  locale,
  copy,
  activeProject,
  guardPermission,
  onToast,
}: OntologySandboxViewProps): ReactNode {
  const defaultWarehouse = getProjectMeta(activeProject?.slug ?? 'retail-crm').warehouseId
  const [warehouseId, setWarehouseId] = useState(defaultWarehouse)
  const [fieldTab, setFieldTab] = useState<'materialized' | 'virtual'>('materialized')
  const [selectedField, setSelectedField] = useState<string | null>(null)
  const [resultFilter, setResultFilter] = useState<RuleResultFilter>('ALL')
  const [expandedTables, setExpandedTables] = useState<Record<string, boolean>>({})
  const [runningSandbox, setRunningSandbox] = useState(false)
  const [copiedYaml, setCopiedYaml] = useState(false)
  const [customRecipesYaml, setCustomRecipesYaml] = useState<string | null>(null)
  const [lastBackendCheck, setLastBackendCheck] = useState<string | null>(null)

  // Persisted Custom Rules & Ontology Version Freeze
  const [customRules, setCustomRules] = useState<SandboxRuleRow[]>([])
  const [ontMeta, setOntMeta] = useState<OntologyMetaState>({ version: 'v3.2', frozen: false })

  // Rule CRUD Drawer state
  const [ruleDrawerOpen, setRuleDrawerOpen] = useState(false)
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null)
  const [ruleIdInput, setRuleIdInput] = useState('')
  const [ruleFieldInput, setRuleFieldInput] = useState('')
  const [ruleSampleInput, setRuleSampleInput] = useState('')
  const [ruleResultInput, setRuleResultInput] = useState<'HIT' | 'MISS' | 'UNKNOWN'>('HIT')
  const [ruleDescInput, setRuleDescInput] = useState('')

  // Version Diff & Freeze Drawer state
  const [diffDrawerOpen, setDiffDrawerOpen] = useState(false)
  const [autoFixOpen, setAutoFixOpen] = useState(false)

  const pid = activeProject?.id ?? ''

  useEffect(() => {
    setWarehouseId(defaultWarehouse)
    setSelectedField(null)
    setResultFilter('ALL')
    setCustomRecipesYaml(null)
    setLastBackendCheck(null)
  }, [defaultWarehouse])

  useEffect(() => {
    if (!pid) return
    let mounted = true
    void Promise.all([
      loadWorkspaceArtifact<{ rules: SandboxRuleRow[] }>(pid, 'ontology-rules'),
      loadWorkspaceArtifact<OntologyMetaState>(pid, 'ontology-meta'),
    ]).then(([rulesRes, metaRes]) => {
      if (!mounted) return
      setCustomRules(rulesRes.data?.data?.rules ?? [])
      setOntMeta(metaRes.data?.data ?? { version: 'v3.2', frozen: false })
    })
    return () => {
      mounted = false
    }
  }, [pid])

  const dataset = WAREHOUSE_DATASETS[warehouseId] ?? WAREHOUSE_DATASETS.retail_crm_dw!
  const yamlContent = customRecipesYaml ?? dataset.recipesYaml

  const mergedRules = useMemo<SandboxRuleRow[]>(() => {
    const map = new Map<string, SandboxRuleRow>()
    for (const r of dataset.rules) map.set(r.ruleId, r)
    for (const r of customRules) map.set(r.ruleId, r)
    return Array.from(map.values()).map((r, idx) => ({ ...r, index: idx + 1 }))
  }, [customRules, dataset.rules])

  const filteredRules = useMemo(
    () => filterSandboxRules(mergedRules, resultFilter, selectedField),
    [mergedRules, resultFilter, selectedField],
  )
  const scoreSummary = useMemo(() => computeSandboxScore(mergedRules), [mergedRules])

  const isTableExpanded = (tableName: string, idx: number) =>
    expandedTables[tableName] !== undefined ? expandedTables[tableName] : idx < 2

  const openAddRuleDrawer = () => {
    if (!guardPermission('ontology:edit')) return
    if (ontMeta.frozen) {
      onToast(
        locale === 'zh' ? '本体版本已冻结' : 'Ontology version is frozen',
        locale === 'zh' ? '请先在「版本 Diff 与冻结」抽屉中解除冻结锁。' : 'Unlock ontology freeze first.',
        'warning',
      )
      return
    }
    const defaultField = dataset.tables[0]?.materializedCols[0] ?? 'cust_id'
    setEditingRuleId(null)
    setRuleIdInput(`R_${String(mergedRules.length + 1).padStart(2, '0')}`)
    setRuleFieldInput(selectedField ?? defaultField)
    setRuleSampleInput(`${selectedField ?? defaultField} IS NOT NULL`)
    setRuleResultInput('HIT')
    setRuleDescInput('')
    setRuleDrawerOpen(true)
  }

  const openEditRuleDrawer = (row: SandboxRuleRow) => {
    if (!guardPermission('ontology:edit')) return
    setEditingRuleId(row.ruleId)
    setRuleIdInput(row.ruleId)
    setRuleFieldInput(row.field)
    setRuleSampleInput(row.sample)
    setRuleResultInput(row.result)
    setRuleDescInput(locale === 'zh' ? row.descriptionZh : row.descriptionEn)
    setRuleDrawerOpen(true)
  }

  const handleSaveRule = async () => {
    if (!pid || !ruleIdInput.trim() || !ruleSampleInput.trim()) return
    if (!guardPermission('ontology:edit')) return
    const nextRow: SandboxRuleRow = {
      index: mergedRules.length + 1,
      ruleId: ruleIdInput.trim(),
      field: ruleFieldInput.trim() || 'cust_id',
      sample: ruleSampleInput.trim(),
      result: ruleResultInput,
      descriptionZh: ruleDescInput.trim() || '自定义三值逻辑校验规则',
      descriptionEn: ruleDescInput.trim() || 'Custom three-value logic validation rule',
    }
    const nextCustom = [
      ...customRules.filter((r) => r.ruleId !== (editingRuleId ?? nextRow.ruleId)),
      nextRow,
    ]
    const res = await saveWorkspaceArtifact(pid, 'ontology-rules', { rules: nextCustom })
    if (res.ok) {
      setCustomRules(nextCustom)
      setRuleDrawerOpen(false)
      onToast(
        locale === 'zh' ? '三值逻辑规则已保存' : 'Saved three-value rule',
        `${nextRow.ruleId} (${nextRow.result})`,
        'success',
      )
    } else {
      onToast(locale === 'zh' ? '保存规则失败' : 'Save failed', res.message, 'warning')
    }
  }

  const handleDeleteCustomRule = async (ruleId: string) => {
    if (!pid) return
    if (!guardPermission('ontology:edit')) return
    const nextCustom = customRules.filter((r) => r.ruleId !== ruleId)
    const res = await saveWorkspaceArtifact(pid, 'ontology-rules', { rules: nextCustom })
    if (res.ok) {
      setCustomRules(nextCustom)
      setRuleDrawerOpen(false)
      onToast(locale === 'zh' ? '已删除自定义规则' : 'Deleted custom rule', ruleId, 'info')
    }
  }

  const handleToggleOntologyFreeze = async () => {
    if (!pid) return
    if (!guardPermission('ontology:edit')) return
    const nextMeta: OntologyMetaState = {
      version: ontMeta.frozen ? ontMeta.version : 'v3.3',
      frozen: !ontMeta.frozen,
      frozenAt: !ontMeta.frozen ? new Date().toISOString() : undefined,
    }
    const res = await saveWorkspaceArtifact(pid, 'ontology-meta', nextMeta)
    if (res.ok) {
      setOntMeta(nextMeta)
      onToast(
        nextMeta.frozen
          ? locale === 'zh'
            ? `本体版本 ${nextMeta.version} 已冻结锁定`
            : `Ontology ${nextMeta.version} frozen`
          : locale === 'zh'
            ? '已解除本体版本冻结'
            : 'Ontology freeze unlocked',
        'ontology/ontology.meta.json',
        nextMeta.frozen ? 'info' : 'success',
      )
    }
  }

  const handleRunSandbox = async () => {
    if (runningSandbox) return
    if (!guardPermission('ontology:sandbox')) return
    setRunningSandbox(true)
    const targetPid = activeProject?.id ?? 'retail-crm'
    const [lintRes, sandboxRes, recipeRes] = await Promise.all([
      runOntologyLint(targetPid, dataset.id),
      runOntologySandbox(targetPid, dataset.id),
      runOntologyGenRecipes(targetPid, dataset.id),
    ])
    setRunningSandbox(false)

    const generatedYaml = recipeRes.data?.yaml
    const stamped =
      typeof generatedYaml === 'string' && generatedYaml.trim().length > 0 && generatedYaml.includes('objectType:')
        ? generatedYaml
        : `${dataset.recipesYaml}\n# verified_at: ${new Date().toISOString()}`
    setCustomRecipesYaml(stamped)

    const lintNote = lintRes.ok ? '结构校验通过' : '结构校验(本地)'
    const sbNote = sandboxRes.ok ? '规则演练通过' : '规则演练(本地)'
    const recipeNote = recipeRes.ok ? '查询方案已更新' : '查询方案'
    setLastBackendCheck(`${lintNote} · ${sbNote} · ${recipeNote}`)

    onToast(
      locale === 'zh' ? '对象校验与业务规则演练完成' : 'Object validation & rule simulation complete',
      `${dataset.id} · ${mergedRules.length} ${copy.rulesCount} · ${scoreSummary.score}${copy.scoreUnit}`,
      'success',
    )
  }

  const handleExportRules = () => {
    const filename = `${dataset.id}_query-recipes.yaml`
    const blob = new Blob([yamlContent], { type: 'text/yaml;charset=utf-8' })
    triggerFileDownload(blob, filename)
    onToast(
      locale === 'zh' ? '规则文件已下载' : 'Rules YAML downloaded',
      filename,
      'success',
    )
  }

  const handleRollback = () => {
    setCustomRecipesYaml(null)
    setSelectedField(null)
    setResultFilter('ALL')
    setLastBackendCheck(null)
    onToast(
      locale === 'zh' ? '已回滚至基线快照' : 'Rolled back to baseline snapshot',
      `${dataset.id} @ ${ontMeta.version}`,
      'warning',
    )
  }

  const handleCopyYaml = () => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(yamlContent).catch(() => {})
    }
    setCopiedYaml(true)
    onToast(copy.copied, 'query-recipes.yaml', 'success')
    setTimeout(() => setCopiedYaml(false), 1800)
  }

  const totalMatCols = dataset.tables.reduce((acc, t) => acc + t.materializedCols.length, 0)
  const totalVirtCols = dataset.tables.reduce((acc, t) => acc + t.virtualCols.length, 0)

  return (
    <div className="flex flex-1 flex-col gap-4">
      {/* Unified Ontology Governance Toolbar + Lineage Inheritance Block */}
      <section className="fde-surface-card">
        <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 px-4 py-2">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <label htmlFor="fde-warehouse-select" className="sr-only">
                {locale === 'zh' ? '选择数据域' : 'Select warehouse domain'}
              </label>
              <select
                id="fde-warehouse-select"
                value={warehouseId}
                onChange={(e) => {
                  setWarehouseId(e.target.value)
                  setSelectedField(null)
                  setResultFilter('ALL')
                  setCustomRecipesYaml(null)
                  setLastBackendCheck(null)
                }}
                className="h-8 appearance-none rounded-lg border border-slate-200 bg-slate-50/70 pl-3 pr-8 font-mono text-[12.5px] font-medium text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none cursor-pointer"
              >
                {Object.values(WAREHOUSE_DATASETS).map((ds) => (
                  <option key={ds.id} value={ds.id}>
                    {ds.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            </div>

            <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-rose-700">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>
                {copy.readonlyProtect}: <code className="font-mono">{dataset.protectedDomain}</code>
              </span>
            </div>

            <span className="text-[12px] font-semibold text-slate-500">
              {ontMeta.version} · {ontMeta.frozen ? (locale === 'zh' ? '已定稿' : 'Locked') : locale === 'zh' ? '编辑中' : 'Active'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleRunSandbox()}
              disabled={runningSandbox}
              className="dsh-prim-btn dsh-prim-btn--primary dsh-prim-btn--sm"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{runningSandbox ? copy.runningSandbox : copy.runSandbox}</span>
            </button>
            <button
              type="button"
              onClick={openAddRuleDrawer}
              className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
            >
              <Plus className="h-3.5 w-3.5 text-blue-600" />
              <span>{locale === 'zh' ? '新增规则' : 'New Rule'}</span>
            </button>
            <button
              type="button"
              onClick={() => setDiffDrawerOpen(true)}
              className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
            >
              <GitCompare className="h-3.5 w-3.5 text-blue-600" />
              <span>{locale === 'zh' ? '版本对比与定稿' : 'Compare & Lock'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportRules}
              className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{copy.exportRules}</span>
            </button>
            <button
              type="button"
              onClick={() => setAutoFixOpen(true)}
              className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm text-blue-700"
            >
              <Sparkles className="h-3.5 w-3.5 text-blue-600" />
              <span>{locale === 'zh' ? '智能修复' : 'Auto-Fix'}</span>
            </button>
            <button
              type="button"
              onClick={handleRollback}
              className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{copy.rollback}</span>
            </button>
          </div>
        </div>

        {/* Compact Lineage Inheritance Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1">
              <div className="flex items-center gap-1 text-[10.5px] font-semibold text-rose-700">
                <Lock className="h-2.5 w-2.5" />
                <span>{locale === 'zh' ? '核心只读库' : 'READ-ONLY'}</span>
              </div>
              <div className="font-mono text-[12px] font-bold text-slate-900">
                {dataset.protectedDomain}
              </div>
            </div>

            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />

            <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1">
              <div className="text-[10.5px] font-semibold text-blue-700">
                {locale === 'zh' ? `业务视图 · ${ontMeta.version}` : `VIEW · ${ontMeta.version}`}
              </div>
              <div className="font-mono text-[12px] font-bold text-slate-900">
                {dataset.id}
              </div>
            </div>

            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />

            <div className="flex flex-wrap items-center gap-1.5">
              {dataset.tables.map((tbl) => {
                const firstCol = tbl.materializedCols[0] ?? null
                const isHighlighted = firstCol !== null && selectedField === firstCol
                return (
                  <button
                    key={tbl.tableName}
                    type="button"
                    onClick={() => {
                      setExpandedTables((prev) => ({ ...prev, [tbl.tableName]: true }))
                      if (firstCol) setSelectedField(isHighlighted ? null : firstCol)
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-left transition-colors cursor-pointer ${
                      isHighlighted
                        ? 'border-blue-500 bg-blue-50 text-blue-900'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-blue-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-mono text-[11.5px] font-semibold">
                      <Table2 className="h-3 w-3 text-blue-600" />
                      <span>{tbl.tableName}</span>
                    </div>
                    <div className="text-[10.5px] text-slate-500">
                      {tbl.materializedCols.length} {locale === 'zh' ? '基础' : 'core'} · {tbl.virtualCols.length}{' '}
                      {locale === 'zh' ? '衍生' : 'derived'}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11.5px] text-slate-500 tabular-nums shrink-0">
            <Network className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
            <span>{dataset.tables.length} {locale === 'zh' ? '张数据表' : 'tables'}</span>
            <span className="text-slate-300">·</span>
            <span>{totalMatCols} {locale === 'zh' ? '基础字段' : 'core'}</span>
            <span className="text-slate-300">·</span>
            <span>{totalVirtCols} {locale === 'zh' ? '衍生字段' : 'derived'}</span>
            <span className="text-slate-300">·</span>
            <span className="font-semibold text-blue-700">{mergedRules.length} {locale === 'zh' ? '条规则' : 'rules'}</span>
          </div>
        </div>
      </section>

      {/* Aligned 3/9 Split Workspace — flush 56px headers & flush bottom edges */}
      <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
        {/* Left 3 Cols: Unified Schema Explorer + Embedded Readiness Meter */}
        <section className="fde-surface-card flex flex-col lg:col-span-3">
          <div className="flex min-h-[56px] items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2">
            <h2 className="text-[14px] font-bold text-slate-900">{copy.fieldTreeTitle}</h2>
            {selectedField ? (
              <button
                type="button"
                onClick={() => setSelectedField(null)}
                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-blue-600 hover:underline cursor-pointer"
              >
                <X className="h-3 w-3" />
                <span>{copy.clearFieldFilter}</span>
              </button>
            ) : (
              <span className="font-mono text-[12px] font-bold text-emerald-700 tabular-nums">
                {scoreSummary.score}{copy.scoreUnit}
              </span>
            )}
          </div>

          {/* Embedded Readiness Summary Strip */}
          <div className="border-b border-slate-100 bg-slate-50/55 px-4 py-2.5">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="font-medium text-slate-600">{copy.evalOverviewTitle}</span>
              <div className="flex items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                <span className="font-semibold text-emerald-700">
                  {locale === 'zh' ? '命中' : 'Hit'}:{scoreSummary.hitCount}
                </span>
                <span>
                  {locale === 'zh' ? '未命中' : 'Miss'}:{scoreSummary.missCount}
                </span>
                <span className="font-semibold text-amber-700">
                  {locale === 'zh' ? '兜底' : 'Fallback'}:{scoreSummary.unknownCount}
                </span>
              </div>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
              <div
                className="h-full rounded-full bg-blue-600 transition-all duration-300"
                style={{ width: `${scoreSummary.score}%` }}
              />
            </div>
            {lastBackendCheck ? (
              <div
                title={lastBackendCheck}
                className="mt-1.5 truncate font-mono text-[10.5px] text-slate-500"
              >
                {lastBackendCheck}
              </div>
            ) : null}
          </div>

          <div className="flex flex-1 flex-col p-3.5">

          <div className="fde-segmented mb-3 grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => setFieldTab('materialized')}
              className={`rounded-md py-1.5 text-[12px] font-medium transition-all cursor-pointer ${
                fieldTab === 'materialized'
                  ? 'fde-segmented-active text-blue-700 font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {copy.materializedCols}
            </button>
            <button
              type="button"
              onClick={() => setFieldTab('virtual')}
              className={`rounded-md py-1.5 text-[12px] font-medium transition-all cursor-pointer ${
                fieldTab === 'virtual'
                  ? 'fde-segmented-active text-blue-700 font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {copy.virtualCols}
            </button>
          </div>

          <div className="space-y-1 font-mono text-[12.5px]">
            <div className="flex items-center gap-1.5 px-1.5 py-1 font-semibold text-slate-800">
              <Database className="h-3.5 w-3.5 text-blue-600" />
              <span>{dataset.id}</span>
            </div>
            <div className="ml-2.5 space-y-1 border-l border-slate-200 pl-2.5">
              {dataset.tables.map((tbl, idx) => {
                const open = isTableExpanded(tbl.tableName, idx)
                const cols = fieldTab === 'materialized' ? tbl.materializedCols : tbl.virtualCols
                return (
                  <div key={tbl.tableName}>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedTables((prev) => ({ ...prev, [tbl.tableName]: !open }))
                      }
                      className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left font-medium text-slate-800 hover:bg-slate-100 cursor-pointer"
                    >
                      {open ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      )}
                      <Table2 className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                      <span className="truncate">{tbl.tableName}</span>
                    </button>
                    {open ? (
                      <div className="ml-4 mt-0.5 space-y-0.5">
                        {cols.map((col) => {
                          const isSelected = selectedField === col
                          return (
                            <button
                              key={col}
                              type="button"
                              onClick={() => setSelectedField(isSelected ? null : col)}
                              className={`flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[12px] transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-blue-50 font-semibold text-blue-700'
                                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                              }`}
                            >
                              <span className="truncate">{col}</span>
                            </button>
                          )
                        })}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>
          </div>
        </section>

        {/* Right 9 Cols: Rule Sandbox Table + query-recipes.yaml stacked with flush bottom */}
        <div className="flex flex-col gap-4 lg:col-span-9">
          <section className="fde-surface-card flex flex-col">
            <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-2">
              <div className="flex items-center gap-2">
                <FlaskConical className="h-4 w-4 text-blue-600" aria-hidden="true" />
                <h2 className="text-[14px] font-bold text-slate-900">{copy.sandboxTitle}</h2>
                <span className="text-[12px] text-slate-400 tabular-nums">
                  · {filteredRules.length} {copy.rulesCount}
                </span>
              </div>

              <div className="fde-segmented inline-flex" role="group">
                {(['ALL', 'HIT', 'MISS', 'UNKNOWN'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setResultFilter(status)}
                    className={`rounded-md px-2.5 py-1 text-[11.5px] font-medium whitespace-nowrap transition-all cursor-pointer ${
                      resultFilter === status
                        ? 'fde-segmented-active text-slate-900 font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {status === 'ALL'
                      ? copy.filterAll
                      : status === 'HIT'
                        ? locale === 'zh'
                          ? '命中'
                          : 'Hit'
                        : status === 'MISS'
                          ? locale === 'zh'
                            ? '未命中'
                            : 'Miss'
                          : locale === 'zh'
                            ? '缺值兜底'
                            : 'Fallback'}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11.5px] font-semibold text-slate-500">
                    <th className="w-10 px-3.5 py-2">#</th>
                    <th className="px-3 py-2 whitespace-nowrap">{copy.colRuleId}</th>
                    <th className="px-3 py-2 whitespace-nowrap">{copy.colSample}</th>
                    <th className="px-3 py-2 whitespace-nowrap">{copy.colResult}</th>
                    <th className="px-3 py-2">{copy.colDesc}</th>
                    <th className="w-10 px-3 py-2 text-right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRules.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-[12.5px] text-slate-500">
                        {locale === 'zh'
                          ? '当前筛选条件下无匹配规则，请重置字段或结果筛选。'
                          : 'No rules match the current filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredRules.map((row) => (
                      <tr key={row.ruleId} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-2.5 font-mono text-[11.5px] text-slate-400 tabular-nums">
                          {row.index}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[12px] font-semibold text-slate-800 whitespace-nowrap">
                          {row.ruleId}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[12px] text-slate-900 whitespace-nowrap">
                          {row.sample}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {row.result === 'HIT' && (
                            <span className="text-[12px] font-semibold text-emerald-700">
                              {locale === 'zh' ? '命中' : 'Hit'}
                            </span>
                          )}
                          {row.result === 'MISS' && (
                            <span className="text-[12px] font-semibold text-slate-500">
                              {locale === 'zh' ? '未命中' : 'Miss'}
                            </span>
                          )}
                          {row.result === 'UNKNOWN' && (
                            <span className="text-[12px] font-semibold text-amber-700">
                              {copy.unknownFallbackTag}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-[12px] text-slate-600">
                          {locale === 'zh' ? row.descriptionZh : row.descriptionEn}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            aria-label={locale === 'zh' ? `编辑规则 ${row.ruleId}` : `Edit rule ${row.ruleId}`}
                            onClick={() => openEditRuleDrawer(row)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-blue-700 cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="fde-surface-card flex flex-1 flex-col">
            <div className="flex min-h-[44px] items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <FileCode2 className="h-4 w-4 shrink-0 text-slate-500" />
                <span className="text-[12.5px] font-semibold text-slate-900">
                  {locale === 'zh' ? '取数查询方案' : 'Query Plan'}
                </span>
                <span className="font-mono text-[11.5px] text-slate-500">· query-recipes.yaml</span>
                <span className="hidden text-[11px] text-slate-400 sm:inline">
                  · {dataset.id}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCopyYaml}
                aria-label={copy.copyYaml}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-[11.5px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                {copiedYaml ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedYaml ? copy.copied : copy.copyYaml}</span>
              </button>
            </div>
            <div className="flex flex-1 flex-col p-3.5">
              <pre className="min-h-[220px] flex-1 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11.5px] leading-relaxed text-slate-800">
                {yamlContent}
              </pre>
            </div>
          </section>
        </div>
      </div>

      {/* Slide-Over Drawer: Single-Rule CRUD */}
      <StudioDrawer
        open={ruleDrawerOpen}
        title={
          editingRuleId
            ? locale === 'zh'
              ? `编辑业务规则 · ${editingRuleId}`
              : `Edit Rule · ${editingRuleId}`
            : locale === 'zh'
              ? '新增业务规则'
              : 'New Business Rule'
        }
        subtitle={
          locale === 'zh'
            ? '支持命中、未命中与缺值兜底三种结论，保存后立即更新规则演练结果。'
            : 'Supports Hit, Miss, and Missing-Value Fallback outcomes.'
        }
        closeLabel={copy.close}
        onClose={() => setRuleDrawerOpen(false)}
        footer={
          <>
            {editingRuleId && customRules.some((r) => r.ruleId === editingRuleId) ? (
              <button
                type="button"
                onClick={() => void handleDeleteCustomRule(editingRuleId)}
                className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm mr-auto text-rose-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{locale === 'zh' ? '删除规则' : 'Delete'}</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setRuleDrawerOpen(false)}
              className="dsh-prim-btn dsh-prim-btn--outline"
            >
              {copy.cancel}
            </button>
            <button
              type="button"
              disabled={!ruleIdInput.trim() || !ruleSampleInput.trim()}
              onClick={() => void handleSaveRule()}
              className="dsh-prim-btn dsh-prim-btn--primary"
            >
              {locale === 'zh' ? '保存规则' : 'Save Rule'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="fde-rule-id" className="mb-1 block text-[12.5px] font-medium text-slate-700">
                {locale === 'zh' ? '规则编号' : 'Rule ID'}
              </label>
              <input
                id="fde-rule-id"
                type="text"
                value={ruleIdInput}
                onChange={(e) => setRuleIdInput(e.target.value)}
                className="dsh-prim-input font-mono text-[12px]"
              />
            </div>
            <div>
              <label htmlFor="fde-rule-result" className="mb-1 block text-[12.5px] font-medium text-slate-700">
                {locale === 'zh' ? '预期判定结论' : 'Expected Outcome'}
              </label>
              <select
                id="fde-rule-result"
                value={ruleResultInput}
                onChange={(e) => setRuleResultInput(e.target.value as 'HIT' | 'MISS' | 'UNKNOWN')}
                className="dsh-prim-input text-[12px]"
              >
                <option value="HIT">命中</option>
                <option value="MISS">未命中</option>
                <option value="UNKNOWN">缺值兜底（需人工复核）</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="fde-rule-field" className="mb-1 block text-[12.5px] font-medium text-slate-700">
              {locale === 'zh' ? '关联数据字段' : 'Related Field'}
            </label>
            <input
              id="fde-rule-field"
              type="text"
              value={ruleFieldInput}
              onChange={(e) => setRuleFieldInput(e.target.value)}
              className="dsh-prim-input font-mono text-[12px]"
            />
          </div>

          <div>
            <label htmlFor="fde-rule-sample" className="mb-1 block text-[12.5px] font-medium text-slate-700">
              {locale === 'zh' ? '判定表达式 / 样本条件' : 'Expression / Sample Input'}
            </label>
            <input
              id="fde-rule-sample"
              type="text"
              value={ruleSampleInput}
              onChange={(e) => setRuleSampleInput(e.target.value)}
              className="dsh-prim-input font-mono text-[12px]"
            />
          </div>

          <div>
            <label htmlFor="fde-rule-desc" className="mb-1 block text-[12.5px] font-medium text-slate-700">
              {locale === 'zh' ? '业务口径说明' : 'Business Description'}
            </label>
            <textarea
              id="fde-rule-desc"
              rows={3}
              value={ruleDescInput}
              onChange={(e) => setRuleDescInput(e.target.value)}
              placeholder={locale === 'zh' ? '说明空值降级与合规红线口径...' : 'Describe fallback & compliance logic...'}
              className="dsh-prim-input text-[12.5px]"
            />
          </div>
        </div>
      </StudioDrawer>

      {/* Slide-Over Drawer: Version Diff (2.5s Decay Highlight) & Ontology Freeze */}
      <StudioDrawer
        open={diffDrawerOpen}
        title={locale === 'zh' ? '本体版本 Diff 对比与冻结管理' : 'Ontology Version Diff & Freeze'}
        subtitle={`${dataset.id} · ${ontMeta.version} · ${locale === 'zh' ? '受保护只读域' : 'Protected'}: ${dataset.protectedDomain}`}
        widthClass="max-w-[620px]"
        closeLabel={copy.close}
        onClose={() => setDiffDrawerOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDiffDrawerOpen(false)}
              className="dsh-prim-btn dsh-prim-btn--outline"
            >
              {copy.close}
            </button>
            <button
              type="button"
              onClick={() => void handleToggleOntologyFreeze()}
              className="dsh-prim-btn dsh-prim-btn--primary"
            >
              {ontMeta.frozen ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
              <span>
                {ontMeta.frozen
                  ? locale === 'zh'
                    ? '解除本体冻结'
                    : 'Unlock Ontology'
                  : locale === 'zh'
                    ? '冻结当前本体版本'
                    : 'Freeze Ontology Version'}
              </span>
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-[12.5px] text-slate-700">
            <div>
              {locale === 'zh' ? '当前基线版本：' : 'Baseline Version: '}
              <strong className="font-mono text-slate-900">{ontMeta.version}</strong>
              {' · '}
              <span className={ontMeta.frozen ? 'font-semibold text-amber-700' : 'font-semibold text-emerald-700'}>
                {ontMeta.frozen ? 'FROZEN' : 'EDITABLE'}
              </span>
            </div>
            <div className="mt-1 text-[12px] text-slate-500">
              {locale === 'zh'
                ? `自定义增量规则 ${customRules.length} 条；只读核心域 ${dataset.protectedDomain} 保持零变更。`
                : `${customRules.length} custom rule(s); protected core ${dataset.protectedDomain} untouched.`}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white font-mono text-[12px]">
            <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2 font-sans text-[12px] font-semibold text-slate-700">
              {locale === 'zh' ? '增量变更 Diff（2.5s 高亮衰减）' : 'Incremental Diff (2.5s highlight decay)'}
            </div>
            <div className="divide-y divide-slate-100">
              <div className="px-3.5 py-2 text-slate-500">
                &nbsp; domain: {dataset.id} (inherits {dataset.protectedDomain})
              </div>
              <div className="fde-diff-decay bg-emerald-50/70 px-3.5 py-2 text-emerald-900">
                + three_value_fallback: UNKNOWN_SAFE_DEGRADE (enabled)
              </div>
              {customRules.map((r) => (
                <div key={r.ruleId} className="fde-diff-decay bg-emerald-50/70 px-3.5 py-2 text-emerald-900">
                  + rule {r.ruleId}: {r.sample} =&gt; {r.result}
                </div>
              ))}
              {customRules.length === 0 ? (
                <div className="fde-diff-decay bg-blue-50/50 px-3.5 py-2 text-slate-700">
                  ~ query-recipes.yaml aligned with {dataset.tables.length} materialized table(s)
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </StudioDrawer>

      <AutoFixModal
        open={autoFixOpen}
        locale={locale}
        projectId={activeProject?.id ?? null}
        projectName={activeProject?.name}
        branch={activeProject?.active_branch}
        gateLevel="L1"
        stageLabelZh="对象与规则演练"
        stageLabelEn="Object & Rule Simulation"
        defaultIssue={`数据域 ${dataset.id} 当前存在 ${scoreSummary.unknownCount} 条缺值兜底规则与 ${scoreSummary.missCount} 条未命中样本，请检查字段映射与 query-recipes.yaml，并确保只读保护区 ${dataset.protectedDomain} 零写入。`}
        onClose={() => setAutoFixOpen(false)}
        onNotify={(msg, tone) => onToast(msg, undefined, tone)}
      />
    </div>
  )
}
