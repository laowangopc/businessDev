import { useEffect, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  Lock,
  Play,
  Plus,
  Save,
  Scale,
  Trash2,
  Unlock,
} from 'lucide-react'
import { apiRequest, type ProjectRecord } from '../../studio-api/fde.ts'
import { loadWorkspaceArtifact, saveWorkspaceArtifact } from '../../studio-api/studio-bridge.ts'
import type { StudioLocaleCode } from '../StudioModal.tsx'
import type { FdeCopy } from '../i18n.ts'
import type { FdePermission, FdeUserRole } from '../rbac-client.ts'
import { WAREHOUSE_DATASETS, getProjectMeta } from '../studio-data.ts'

interface ProfileCol {
  name: string
  nullRate: number
  distinctCount: number
}

interface ProfileTable {
  tableName: string
  rowCount: number
  primaryKeyCandidate: string | null
  columns: ProfileCol[]
}

interface SpecMetaState {
  frozen: boolean
  frozenAt?: string
  targetUsers: string[]
  inputSources: string[]
  redlines: string
}

interface ArbitrationRow {
  id: string
  field: string
  primarySource: 'ECIF' | 'DWS' | 'BOMP' | 'CORE_LEDGER'
  conflictStrategy: string
  cqrsMode: 'READ_ONLY' | 'WRITE_WITH_AUDIT'
}

interface GoldenCaseRow {
  id: string
  query: string
  expectedAction: string
  sourceSystem: string
}

const DEFAULT_SPEC_META: SpecMetaState = {
  frozen: false,
  targetUsers: ['零售客户经理', '支行风控专员'],
  inputSources: ['ECIF 客户主数据', 'DWS 宽表', 'BOMP 本体切片'],
  redlines: '严禁修改只读保护域 ipc_mfg_dd；高空值字段强制降级 UNKNOWN 并提示人工复核。',
}

const DEFAULT_ARBITRATION: ArbitrationRow[] = [
  {
    id: 'arb-1',
    field: 'cust_aum_amt',
    primarySource: 'DWS',
    conflictStrategy: 'DWS T+1 资产优先，差异 >5% 触发复核',
    cqrsMode: 'READ_ONLY',
  },
  {
    id: 'arb-2',
    field: 'cust_risk_rating',
    primarySource: 'ECIF',
    conflictStrategy: 'ECIF 客户主数据为准，缺失按 UNKNOWN 兜底',
    cqrsMode: 'READ_ONLY',
  },
  {
    id: 'arb-3',
    field: 'followup_task_status',
    primarySource: 'BOMP',
    conflictStrategy: '写操作经审计流水落库，禁止直接覆写核心账务',
    cqrsMode: 'WRITE_WITH_AUDIT',
  },
]

const PRESET_20_GOLDEN_CASES: GoldenCaseRow[] = Array.from({ length: 20 }, (_, i) => {
  const n = String(i + 1).padStart(2, '0')
  const templates = [
    { q: '查询高净值客户本月 AUM 变动及到期理财清单', act: 'customer-segment-lookup → HIT', src: 'DWS+ECIF' },
    { q: '核验不良资产抵质押物底稿是否齐全', act: 'npl-evidence-checker → HIT', src: 'BOMP+DOC' },
    { q: '客户风险测评字段为空时生成理财配置建议', act: '三值逻辑 → UNKNOWN 兜底提示', src: 'ECIF' },
    { q: '对授信白名单外客户发起额度提升预审', act: 'credit-policy-guard → 拦截拒绝', src: 'CORE_LEDGER' },
  ]
  const tpl = templates[i % templates.length]!
  return {
    id: `GC-${n}`,
    query: `[样本 ${n}] ${tpl.q}`,
    expectedAction: tpl.act,
    sourceSystem: tpl.src,
  }
})

const USER_ROLE_OPTIONS = ['零售客户经理', '私行理财顾问', '对公授信审批官', '支行风控专员', '不良资产清收岗']

export interface SpecDataViewProps {
  locale: StudioLocaleCode
  copy: FdeCopy
  activeRole: FdeUserRole
  activeProject: ProjectRecord | null
  guardPermission: (perm: FdePermission) => boolean
  onToast: (title: string, detail?: string, tone?: 'info' | 'success' | 'warning') => void
}

export function SpecDataView({
  locale,
  copy,
  activeProject,
  guardPermission,
  onToast,
}: SpecDataViewProps): ReactNode {
  const [tab, setTab] = useState<'spec' | 'tacit' | 'arbitration' | 'golden'>('spec')
  const [specYaml, setSpecYaml] = useState('')
  const [tacitYaml, setTacitYaml] = useState('')
  const [savedSpec, setSavedSpec] = useState('')
  const [savedTacit, setSavedTacit] = useState('')
  const [loadingFiles, setLoadingFiles] = useState(false)
  const [saving, setSaving] = useState(false)
  const [probing, setProbing] = useState(false)
  const [tables, setTables] = useState<ProfileTable[]>([])

  // Structured Spec Metadata & Freeze state
  const [specMeta, setSpecMeta] = useState<SpecMetaState>(DEFAULT_SPEC_META)
  // Multi-source Arbitration & CQRS rows
  const [arbitrationRows, setArbitrationRows] = useState<ArbitrationRow[]>(DEFAULT_ARBITRATION)
  const [newArbField, setNewArbField] = useState('')
  const [newArbSource, setNewArbSource] = useState<ArbitrationRow['primarySource']>('ECIF')
  const [newArbStrategy, setNewArbStrategy] = useState('')
  const [newArbCqrs, setNewArbCqrs] = useState<ArbitrationRow['cqrsMode']>('READ_ONLY')

  // Golden Historical Dataset (>=20 cases)
  const [goldenCases, setGoldenCases] = useState<GoldenCaseRow[]>(PRESET_20_GOLDEN_CASES.slice(0, 6))
  const [newCaseQuery, setNewCaseQuery] = useState('')
  const [newCaseExpected, setNewCaseExpected] = useState('')

  const pid = activeProject?.id ?? ''
  const meta = getProjectMeta(activeProject?.slug ?? 'retail-crm')
  const warehouse = WAREHOUSE_DATASETS[meta.warehouseId] ?? WAREHOUSE_DATASETS.retail_crm_dw!

  useEffect(() => {
    if (!pid) return
    let mounted = true
    setLoadingFiles(true)
    setTables([])
    void Promise.all([
      apiRequest<{ content: string }>(`/projects/${encodeURIComponent(pid)}/spec`),
      apiRequest<{ content: string }>(`/projects/${encodeURIComponent(pid)}/tacit-rules`),
      loadWorkspaceArtifact<SpecMetaState>(pid, 'spec-meta'),
      loadWorkspaceArtifact<{ rows: ArbitrationRow[] }>(pid, 'arbitration'),
      loadWorkspaceArtifact<{ cases: GoldenCaseRow[] }>(pid, 'golden-cases'),
      apiRequest<{ snapshot?: { tables?: ProfileTable[] } }>(
        `/projects/${encodeURIComponent(pid)}/data-probe`,
        {
          method: 'POST',
          body: {
            sourceName: warehouse.id,
            tables: warehouse.sampleProbePayload,
          },
        },
      ),
    ]).then(([specRes, tacitRes, metaRes, arbRes, goldenRes, probeRes]) => {
      if (!mounted) return
      const s = specRes.ok && specRes.data ? specRes.data.content : ''
      const t = tacitRes.ok && tacitRes.data ? tacitRes.data.content : ''
      setSpecYaml(s)
      setSavedSpec(s)
      setTacitYaml(t)
      setSavedTacit(t)
      setSpecMeta(metaRes.data?.data ?? DEFAULT_SPEC_META)
      setArbitrationRows(arbRes.data?.data?.rows ?? DEFAULT_ARBITRATION)
      setGoldenCases(goldenRes.data?.data?.cases ?? PRESET_20_GOLDEN_CASES.slice(0, 6))
      if (probeRes.ok && probeRes.data?.snapshot?.tables) {
        setTables(probeRes.data.snapshot.tables)
      }
      setLoadingFiles(false)
    })
    return () => {
      mounted = false
    }
  }, [pid, warehouse.id, warehouse.sampleProbePayload])

  const isDirty = tab === 'spec' ? specYaml !== savedSpec : tab === 'tacit' ? tacitYaml !== savedTacit : false

  const handleToggleFreeze = async () => {
    if (!pid) return
    if (!guardPermission('spec:freeze')) return
    const nextMeta: SpecMetaState = {
      ...specMeta,
      frozen: !specMeta.frozen,
      frozenAt: !specMeta.frozen ? new Date().toISOString() : undefined,
    }
    const res = await saveWorkspaceArtifact(pid, 'spec-meta', nextMeta)
    if (res.ok) {
      setSpecMeta(nextMeta)
      onToast(
        nextMeta.frozen
          ? locale === 'zh'
            ? '业务需求已定稿锁定'
            : 'Requirements locked'
          : locale === 'zh'
            ? '已解除需求锁定，可继续修改'
            : 'Requirements unlocked for editing',
        'spec/spec.meta.json',
        nextMeta.frozen ? 'info' : 'success',
      )
    } else {
      onToast(locale === 'zh' ? '冻结操作失败' : 'Freeze failed', res.message, 'warning')
    }
  }

  const handleSaveMeta = async (next: SpecMetaState) => {
    setSpecMeta(next)
    if (!pid) return
    if (!guardPermission('spec:edit')) return
    const res = await saveWorkspaceArtifact(pid, 'spec-meta', next)
    if (res.ok) {
      onToast(locale === 'zh' ? '结构化 Spec 约束已保存' : 'Spec metadata saved', 'spec/spec.meta.json', 'success')
    }
  }

  const handleSave = async () => {
    if (!pid || saving) return
    if (!guardPermission('spec:edit')) return
    if (tab === 'spec' && specMeta.frozen) {
      onToast(
        locale === 'zh' ? 'Spec 当前处于冻结状态' : 'Spec is currently frozen',
        locale === 'zh' ? '请先解除冻结锁后再修改并保存。' : 'Unlock Spec freeze before saving edits.',
        'warning',
      )
      return
    }
    setSaving(true)
    const endpoint = tab === 'spec' ? '/spec' : '/tacit-rules'
    const content = tab === 'spec' ? specYaml : tacitYaml
    const res = await apiRequest(`/projects/${encodeURIComponent(pid)}${endpoint}`, {
      method: 'PUT',
      body: { content },
    })
    setSaving(false)
    if (res.ok) {
      if (tab === 'spec') setSavedSpec(content)
      else setSavedTacit(content)
      onToast(copy.savedContract, tab === 'spec' ? 'spec/spec.yaml' : 'spec/tacit_rules.yaml', 'success')
    } else {
      onToast(locale === 'zh' ? '保存失败' : 'Save failed', res.error ?? undefined, 'warning')
    }
  }

  const handleAddArbitration = async () => {
    if (!pid || !newArbField.trim()) return
    if (!guardPermission('spec:edit')) return
    const next: ArbitrationRow[] = [
      ...arbitrationRows,
      {
        id: `arb-${Date.now()}`,
        field: newArbField.trim(),
        primarySource: newArbSource,
        conflictStrategy: newArbStrategy.trim() || `${newArbSource} 为准，冲突写审计告警`,
        cqrsMode: newArbCqrs,
      },
    ]
    const res = await saveWorkspaceArtifact(pid, 'arbitration', { rows: next })
    if (res.ok) {
      setArbitrationRows(next)
      setNewArbField('')
      setNewArbStrategy('')
      onToast(locale === 'zh' ? '已保存多源仲裁规则' : 'Saved arbitration rule', 'spec/arbitration.json', 'success')
    } else {
      onToast(locale === 'zh' ? '保存失败' : 'Save failed', res.message, 'warning')
    }
  }

  const handleDeleteArbitration = async (id: string) => {
    if (!pid) return
    if (!guardPermission('spec:edit')) return
    const next = arbitrationRows.filter((r) => r.id !== id)
    const res = await saveWorkspaceArtifact(pid, 'arbitration', { rows: next })
    if (res.ok) {
      setArbitrationRows(next)
      onToast(locale === 'zh' ? '已移除仲裁条目' : 'Removed arbitration rule', undefined, 'info')
    }
  }

  const handleBatchImport20Golden = async () => {
    if (!pid) return
    if (!guardPermission('spec:edit')) return
    const res = await saveWorkspaceArtifact(pid, 'golden-cases', { cases: PRESET_20_GOLDEN_CASES })
    if (res.ok) {
      setGoldenCases(PRESET_20_GOLDEN_CASES)
      onToast(
        locale === 'zh' ? '已导入 20 条银行历史黄金样本（达标）' : 'Imported 20 golden baseline cases',
        'evals/golden-cases.json',
        'success',
      )
    } else {
      onToast(locale === 'zh' ? '导入失败' : 'Import failed', res.message, 'warning')
    }
  }

  const handleAddGoldenCase = async () => {
    if (!pid || !newCaseQuery.trim()) return
    if (!guardPermission('spec:edit')) return
    const next: GoldenCaseRow[] = [
      ...goldenCases,
      {
        id: `GC-${String(goldenCases.length + 1).padStart(2, '0')}`,
        query: newCaseQuery.trim(),
        expectedAction: newCaseExpected.trim() || '合规查询 → HIT',
        sourceSystem: 'ECIF+DWS',
      },
    ]
    const res = await saveWorkspaceArtifact(pid, 'golden-cases', { cases: next })
    if (res.ok) {
      setGoldenCases(next)
      setNewCaseQuery('')
      setNewCaseExpected('')
      onToast(locale === 'zh' ? '已追加黄金样本' : 'Added golden case', `总计 ${next.length} 条`, 'success')
    }
  }

  const handleRunProbe = async () => {
    if (!pid || probing) return
    if (!guardPermission('data:probe')) return
    setProbing(true)
    const res = await apiRequest<{ snapshot?: { tables?: ProfileTable[] } }>(
      `/projects/${encodeURIComponent(pid)}/data-probe`,
      {
        method: 'POST',
        body: {
          sourceName: warehouse.id,
          tables: warehouse.sampleProbePayload,
        },
      },
    )
    setProbing(false)
    if (res.ok && res.data?.snapshot?.tables) {
      setTables(res.data.snapshot.tables)
      onToast(
        locale === 'zh' ? '数据探查完成' : 'Data profiling complete',
        `${warehouse.id} · ${res.data.snapshot.tables.length} ${locale === 'zh' ? '张样本表' : 'table(s)'}`,
        'success',
      )
    } else {
      onToast(locale === 'zh' ? '探查失败' : 'Probe failed', res.error ?? undefined, 'warning')
    }
  }

  const goldenReady = goldenCases.length >= 20

  return (
    <div className="flex flex-1 flex-col gap-4">
      {/* Structured Spec Metadata & Freeze Strip */}
      <section className="fde-surface-card px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[14px] font-bold text-slate-900">
                {locale === 'zh' ? '业务需求规格与定稿锁定' : 'Business Requirements & Sign-Off Lock'}
              </h2>
              <span
                className={`text-[11.5px] font-semibold ${
                  specMeta.frozen ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {specMeta.frozen
                  ? locale === 'zh'
                    ? '· 已定稿锁定'
                    : '· Locked'
                  : locale === 'zh'
                    ? '· 草稿编辑中'
                    : '· Editable'}
              </span>
              <span className="text-[12px] text-slate-400">·</span>
              <span className="text-[12px] text-slate-500">
                {locale === 'zh'
                  ? `标准案例 ${goldenCases.length}/20 · 口径优先级 ${arbitrationRows.length} 条`
                  : `Benchmarks ${goldenCases.length}/20 · Data Priority ${arbitrationRows.length}`}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!pid}
              onClick={() => void handleToggleFreeze()}
              className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
            >
              {specMeta.frozen ? (
                <>
                  <Unlock className="h-3.5 w-3.5 text-amber-600" />
                  <span>{locale === 'zh' ? '解除定稿锁定' : 'Unlock Draft'}</span>
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5 text-blue-600" />
                  <span>{locale === 'zh' ? '锁定需求定稿' : 'Lock Sign-Off'}</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
          <span className="text-[12px] font-medium text-slate-500">
            {locale === 'zh' ? '目标用户角色：' : 'Target Roles:'}
          </span>
          {USER_ROLE_OPTIONS.map((roleLabel) => {
            const active = specMeta.targetUsers.includes(roleLabel)
            return (
              <button
                key={roleLabel}
                type="button"
                disabled={specMeta.frozen}
                onClick={() => {
                  const nextUsers = active
                    ? specMeta.targetUsers.filter((r) => r !== roleLabel)
                    : [...specMeta.targetUsers, roleLabel]
                  if (nextUsers.length === 0) return
                  void handleSaveMeta({ ...specMeta, targetUsers: nextUsers })
                }}
                className={`rounded-md border px-2.5 py-0.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-blue-300 bg-blue-50 text-blue-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {roleLabel}
              </button>
            )
          })}
        </div>
      </section>

      {/* Main 12-Col Split */}
      <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
        <section className="fde-surface-card flex flex-col lg:col-span-6">
          <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2">
            <div className="fde-segmented inline-flex flex-nowrap overflow-x-auto" role="tablist">
              {(
                [
                  { id: 'spec', label: locale === 'zh' ? '业务需求' : 'Requirements', title: copy.specTab },
                  { id: 'tacit', label: locale === 'zh' ? '经验规则' : 'Expert Rules', title: copy.tacitTab },
                  { id: 'arbitration', label: locale === 'zh' ? '口径优先级' : 'Data Priority', title: locale === 'zh' ? '多源数据口径优先级与读写限制' : 'Multi-Source Priority & Access' },
                  { id: 'golden', label: locale === 'zh' ? `标准案例 (${goldenCases.length}/20)` : `Benchmarks (${goldenCases.length}/20)`, title: locale === 'zh' ? '历史标准业务案例集' : 'Benchmark Historical Cases' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  title={item.title}
                  aria-selected={tab === item.id}
                  onClick={() => setTab(item.id)}
                  className={`rounded-md px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap transition-all cursor-pointer ${
                    tab === item.id
                      ? 'fde-segmented-active text-blue-700 font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {tab === 'spec' || tab === 'tacit' ? (
              <div className="flex items-center gap-2 shrink-0">
                {isDirty ? (
                  <span className="text-[11.5px] font-medium text-amber-700 whitespace-nowrap">{copy.unsavedChanges}</span>
                ) : null}
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  disabled={saving || !pid || (tab === 'spec' && specMeta.frozen)}
                  className="dsh-prim-btn dsh-prim-btn--primary dsh-prim-btn--sm"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{saving ? copy.saving : copy.saveContract}</span>
                </button>
              </div>
            ) : null}
          </div>

          <div className="flex flex-1 flex-col p-4">
            {tab === 'spec' || tab === 'tacit' ? (
              <>
                <label htmlFor="fde-contract-editor" className="sr-only">
                  {tab === 'spec' ? copy.specTab : copy.tacitTab}
                </label>
                {loadingFiles ? (
                  <div className="space-y-3 p-2">
                    <div className="fde-skeleton h-8 w-1/2" />
                    <div className="fde-skeleton h-[420px] w-full" />
                  </div>
                ) : (
                  <>
                    <textarea
                      id="fde-contract-editor"
                      readOnly={tab === 'spec' && specMeta.frozen}
                      value={tab === 'spec' ? specYaml : tacitYaml}
                      onChange={(e) =>
                        tab === 'spec' ? setSpecYaml(e.target.value) : setTacitYaml(e.target.value)
                      }
                      spellCheck={false}
                      className={`min-h-[360px] flex-1 w-full resize-y rounded-lg border border-slate-200 p-3.5 font-mono text-[12.5px] leading-relaxed text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none ${
                        tab === 'spec' && specMeta.frozen ? 'bg-slate-100/80 text-slate-500' : 'bg-slate-50'
                      }`}
                    />
                    <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-[11.5px]">
                      <div>
                        <span className="text-slate-400">{locale === 'zh' ? '规格文档' : 'Document'}</span>
                        <div className="mt-0.5 truncate font-mono font-semibold text-slate-800">
                          {tab === 'spec' ? 'spec/spec.yaml' : 'spec/tacit_rules.yaml'}
                        </div>
                      </div>
                      <div>
                        <span className="text-slate-400">{locale === 'zh' ? '文档行数 / 状态' : 'Lines / Status'}</span>
                        <div className="mt-0.5 font-mono font-semibold text-slate-800 tabular-nums">
                          {(tab === 'spec' ? specYaml : tacitYaml).split('\n').length}{' '}
                          {locale === 'zh' ? '行' : 'lines'} ·{' '}
                          <span className={specMeta.frozen ? 'text-amber-700' : 'text-emerald-700'}>
                            {specMeta.frozen
                              ? locale === 'zh'
                                ? '已定稿'
                                : 'Locked'
                              : locale === 'zh'
                                ? '编辑中'
                                : 'Draft'}
                          </span>
                        </div>
                      </div>
                      <div>
                        <span className="text-slate-400">{locale === 'zh' ? '案例与口径覆盖' : 'Coverage'}</span>
                        <div className="mt-0.5 font-mono font-semibold text-slate-800 tabular-nums">
                          {goldenCases.length}/20 {locale === 'zh' ? '案例' : 'cases'} · {arbitrationRows.length}{' '}
                          {locale === 'zh' ? '口径' : 'rules'}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </>
            ) : tab === 'arbitration' ? (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-[12.5px] text-slate-600">
                  <Scale className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>
                    {locale === 'zh'
                      ? '当 ECIF、DWS、BOMP 等系统数据口径冲突时，指定以哪个系统为准及是否允许修改。'
                      : 'Define which source system takes priority when data conflicts and whether writes are allowed.'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-12">
                  <input
                    type="text"
                    value={newArbField}
                    onChange={(e) => setNewArbField(e.target.value)}
                    placeholder={locale === 'zh' ? '字段名，如 cust_credit_grade' : 'Field name'}
                    className="dsh-prim-input h-8 font-mono text-[12px] sm:col-span-4"
                  />
                  <select
                    value={newArbSource}
                    onChange={(e) =>
                      setNewArbSource(e.target.value as ArbitrationRow['primarySource'])
                    }
                    className="dsh-prim-input h-8 py-0.5 text-[12px] sm:col-span-3"
                  >
                    <option value="ECIF">ECIF</option>
                    <option value="DWS">DWS</option>
                    <option value="BOMP">BOMP</option>
                    <option value="CORE_LEDGER">CORE_LEDGER</option>
                  </select>
                  <select
                    value={newArbCqrs}
                    onChange={(e) => setNewArbCqrs(e.target.value as ArbitrationRow['cqrsMode'])}
                    className="dsh-prim-input h-8 py-0.5 text-[12px] sm:col-span-3"
                  >
                    <option value="READ_ONLY">仅允许查询</option>
                    <option value="WRITE_WITH_AUDIT">留痕受控修改</option>
                  </select>
                  <button
                    type="button"
                    disabled={!newArbField.trim()}
                    onClick={() => void handleAddArbitration()}
                    className="dsh-prim-btn dsh-prim-btn--primary dsh-prim-btn--sm justify-center sm:col-span-2"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{locale === 'zh' ? '添加' : 'Add'}</span>
                  </button>
                  <input
                    type="text"
                    value={newArbStrategy}
                    onChange={(e) => setNewArbStrategy(e.target.value)}
                    placeholder={locale === 'zh' ? '冲突处理说明（可选）' : 'Conflict resolution note'}
                    className="dsh-prim-input h-8 text-[12px] sm:col-span-12"
                  />
                </div>

                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[460px] border-collapse text-left text-[12.5px]">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="px-3 py-2 font-semibold">{locale === 'zh' ? '数据字段' : 'Field'}</th>
                        <th className="px-3 py-2 font-semibold">{locale === 'zh' ? '优先系统' : 'Primary'}</th>
                        <th className="px-3 py-2 font-semibold">{locale === 'zh' ? '读写权限' : 'Access'}</th>
                        <th className="px-3 py-2 font-semibold">{locale === 'zh' ? '口径说明' : 'Policy'}</th>
                        <th className="w-10 px-2 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {arbitrationRows.map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2.5 font-mono font-semibold text-slate-900">{row.field}</td>
                          <td className="px-3 py-2.5 font-mono text-blue-700">{row.primarySource}</td>
                          <td className="px-3 py-2.5 text-[11.5px] text-slate-600">
                            {row.cqrsMode === 'READ_ONLY'
                              ? locale === 'zh'
                                ? '只读'
                                : 'Read-Only'
                              : locale === 'zh'
                                ? '受控留痕写'
                                : 'Audited Write'}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">{row.conflictStrategy}</td>
                          <td className="px-2 py-2.5 text-right">
                            <button
                              type="button"
                              aria-label="Delete arbitration"
                              onClick={() => void handleDeleteArbitration(row.id)}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <div>
                    <div className="flex items-center gap-2 text-[13px] font-bold text-slate-900">
                      <FileSpreadsheet className="h-4 w-4 text-blue-600" />
                      <span>
                        {locale === 'zh'
                          ? `黄金历史样本集 (${goldenCases.length} / 20)`
                          : `Golden Historical Dataset (${goldenCases.length} / 20)`}
                      </span>
                      <span className={goldenReady ? 'text-emerald-700' : 'text-amber-700'}>
                        {goldenReady
                          ? locale === 'zh'
                            ? '· 已达标'
                            : '· Ready'
                          : locale === 'zh'
                            ? '· 需 >=20 条'
                            : '· Need >=20'}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-48 overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full rounded-full transition-all ${
                          goldenReady ? 'bg-emerald-500' : 'bg-blue-600'
                        }`}
                        style={{ width: `${Math.min(100, (goldenCases.length / 20) * 100)}%` }}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleBatchImport20Golden()}
                    className="dsh-prim-btn dsh-prim-btn--primary dsh-prim-btn--sm"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{locale === 'zh' ? '一键导入 20 条基线样本' : 'Import 20 Baseline Cases'}</span>
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={newCaseQuery}
                    onChange={(e) => setNewCaseQuery(e.target.value)}
                    placeholder={locale === 'zh' ? '新增真实业务提问...' : 'Add historical query...'}
                    className="dsh-prim-input h-8 flex-1 text-[12px]"
                  />
                  <input
                    type="text"
                    value={newCaseExpected}
                    onChange={(e) => setNewCaseExpected(e.target.value)}
                    placeholder={locale === 'zh' ? '期望行为 / 结论' : 'Expected outcome'}
                    className="dsh-prim-input h-8 w-44 text-[12px]"
                  />
                  <button
                    type="button"
                    disabled={!newCaseQuery.trim()}
                    onClick={() => void handleAddGoldenCase()}
                    className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm"
                  >
                    {locale === 'zh' ? '追加' : 'Append'}
                  </button>
                </div>

                <div className="max-h-[260px] overflow-y-auto rounded-lg border border-slate-200">
                  <table className="w-full border-collapse text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="px-3 py-2 font-semibold">ID</th>
                        <th className="px-3 py-2 font-semibold">{locale === 'zh' ? '历史业务问题' : 'Query'}</th>
                        <th className="px-3 py-2 font-semibold">{locale === 'zh' ? '期望行为' : 'Expected'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {goldenCases.map((gc) => (
                        <tr key={gc.id} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2 font-mono font-semibold text-slate-700 whitespace-nowrap">
                            {gc.id}
                          </td>
                          <td className="px-3 py-2 text-slate-800">{gc.query}</td>
                          <td className="px-3 py-2 font-mono text-[11.5px] text-blue-700">{gc.expectedAction}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="fde-surface-card flex flex-col lg:col-span-6">
          <div className="flex min-h-[56px] items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="truncate text-[14.5px] font-bold text-slate-900">{copy.dataProbeTitle}</h2>
              <span className="hidden truncate text-[11.5px] text-slate-400 xl:inline">
                · {copy.dataProbeSubtitle}
              </span>
            </div>
            {tables.length > 0 ? (
              <button
                type="button"
                onClick={() => void handleRunProbe()}
                disabled={probing || !pid}
                className="dsh-prim-btn dsh-prim-btn--outline dsh-prim-btn--sm shrink-0"
              >
                <Play className="h-3.5 w-3.5 text-blue-600" />
                <span>
                  {probing
                    ? copy.probingData
                    : locale === 'zh'
                      ? '重新核验'
                      : 'Re-verify'}
                </span>
              </button>
            ) : null}
          </div>

          <div className="flex flex-1 flex-col p-4">
            {tables.length === 0 ? (
              <div className="flex min-h-[300px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10 text-center">
                <Database className="mb-3 h-7 w-7 text-slate-400" />
                <p className="max-w-sm text-[13px] leading-relaxed text-slate-600">
                  {copy.dataProbeEmpty}
                </p>
                <p className="mt-2 font-mono text-[12px] text-slate-400">
                  {warehouse.id} · {Object.keys(warehouse.sampleProbePayload).join(', ')}
                </p>
                <button
                  type="button"
                  onClick={() => void handleRunProbe()}
                  disabled={probing || !pid}
                  className="dsh-prim-btn dsh-prim-btn--primary mt-4"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{probing ? copy.probingData : copy.runDataProbe}</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-1 flex-col gap-4">
                {tables.map((t) => {
                  const sampleRows = warehouse.sampleProbePayload[t.tableName] ?? []
                  const sampleKeys = sampleRows[0] ? Object.keys(sampleRows[0]) : []
                  return (
                    <div key={t.tableName} className="space-y-3">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]">
                        <span className="font-mono font-semibold text-slate-900">{t.tableName}</span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-slate-600 tabular-nums">
                          {copy.sampleRows}: {t.rowCount}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-slate-600">
                          {copy.pkCandidate}:{' '}
                          <code className="font-mono text-slate-900">
                            {t.primaryKeyCandidate ?? '—'}
                          </code>
                        </span>
                      </div>

                      <div className="overflow-x-auto rounded-lg border border-slate-200">
                        <table className="w-full min-w-[440px] border-collapse text-left text-[12px]">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                              <th className="px-3 py-2 font-semibold">{copy.colFieldName}</th>
                              <th className="px-2.5 py-2 text-right font-semibold">{copy.colDistinct}</th>
                              <th className="px-2.5 py-2 font-semibold">{copy.colNullRate}</th>
                              <th className="px-3 py-2 font-semibold">{copy.colRisk}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white">
                            {t.columns.map((c) => {
                              const pct = Math.round(c.nullRate * 100)
                              const highNull = c.nullRate >= 0.3
                              return (
                                <tr key={c.name} className="hover:bg-slate-50/70">
                                  <td className="px-3 py-2 font-mono font-medium text-slate-900">
                                    {c.name}
                                  </td>
                                  <td className="px-2.5 py-2 text-right font-mono text-slate-700 tabular-nums">
                                    {c.distinctCount}
                                  </td>
                                  <td className="px-2.5 py-2">
                                    <div className="flex items-center gap-2">
                                      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                                        <div
                                          className={`h-full rounded-full ${
                                            highNull ? 'bg-amber-500' : 'bg-emerald-500'
                                          }`}
                                          style={{ width: `${Math.max(pct, 4)}%` }}
                                        />
                                      </div>
                                      <span className="font-mono text-[11.5px] text-slate-700 tabular-nums">
                                        {pct}%
                                      </span>
                                    </div>
                                  </td>
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    {highNull ? (
                                      <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                                        <AlertTriangle className="h-3.5 w-3.5" />
                                        {copy.riskUnknownFallback}
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                        {copy.riskNormal}
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>

                      {sampleRows.length > 0 && sampleKeys.length > 0 ? (
                        <div>
                          <div className="mb-1.5 text-[11.5px] font-semibold text-slate-500">
                            {locale === 'zh'
                              ? `脱敏样本行只读预览（前 ${sampleRows.length} 条）`
                              : `Desensitized Sample Rows (${sampleRows.length})`}
                          </div>
                          <div className="overflow-x-auto rounded-lg border border-slate-200">
                            <table className="w-full border-collapse text-left font-mono text-[11.5px]">
                              <thead>
                                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                                  {sampleKeys.map((k) => (
                                    <th key={k} className="px-2.5 py-1.5 font-semibold whitespace-nowrap">
                                      {k}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 bg-white">
                                {sampleRows.map((row, idx) => (
                                  <tr key={idx} className="hover:bg-slate-50/70">
                                    {sampleKeys.map((k) => {
                                      const val = row[k]
                                      return (
                                        <td
                                          key={k}
                                          className={`px-2.5 py-1.5 whitespace-nowrap ${
                                            val === null || val === undefined
                                              ? 'font-semibold text-amber-600'
                                              : 'text-slate-700'
                                          }`}
                                        >
                                          {val === null || val === undefined ? 'NULL' : String(val)}
                                        </td>
                                      )
                                    })}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )
                })}

                <div className="mt-auto grid grid-cols-3 gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-[11.5px]">
                  <div>
                    <span className="text-slate-400">{locale === 'zh' ? '只读数据源' : 'Read-Only Source'}</span>
                    <div className="mt-0.5 truncate font-mono font-semibold text-slate-800">
                      {warehouse.id}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-400">{locale === 'zh' ? '核验范围' : 'Verified Scope'}</span>
                    <div className="mt-0.5 font-mono font-semibold text-slate-800 tabular-nums">
                      {tables.length} {locale === 'zh' ? '张表' : 'tbl'} ·{' '}
                      {tables.reduce((acc, item) => acc + item.columns.length, 0)} {locale === 'zh' ? '个字段' : 'fields'}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-400">{locale === 'zh' ? '安全保护' : 'Safety'}</span>
                    <div className="mt-0.5 font-semibold text-emerald-700">
                      {locale === 'zh' ? '无敏感明文 · 只读' : 'Masked · Read-Only'}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
