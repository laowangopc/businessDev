import type { StudioLocaleCode } from './StudioModal.tsx'

export type FdePageId = 'projects' | 'spec' | 'ontology' | 'skills' | 'platform' | 'eval'
export type AdapterId = 'bomp65' | 'dify' | 'openapi' | 'offline'
export type EvalTabId = 'baseline' | 'diff' | 'prr'
export type ClusterId = 'fetch_error' | 'call_error' | 'judge_bias'
export type RuleResultFilter = 'ALL' | 'HIT' | 'MISS' | 'UNKNOWN'

export interface ProjectMeta {
  slug: string
  domainZh: string
  domainEn: string
  subtitleZh: string
  subtitleEn: string
  warehouseId: string
  gateLevelReached: number
}

export interface WarehouseTableDef {
  tableName: string
  materializedCols: readonly string[]
  virtualCols: readonly string[]
}

export interface SandboxRuleRow {
  index: number
  ruleId: string
  field: string
  sample: string
  result: 'HIT' | 'MISS' | 'UNKNOWN'
  descriptionZh: string
  descriptionEn: string
}

export interface WarehouseDataset {
  id: string
  label: string
  protectedDomain: string
  tables: readonly WarehouseTableDef[]
  rules: readonly SandboxRuleRow[]
  recipesYaml: string
  sampleProbePayload: Record<string, Array<Record<string, unknown>>>
}

export interface AdapterEndpointRow {
  method: 'GET' | 'POST' | 'PUT'
  path: string
  mappedTo: string
  descriptionZh: string
  descriptionEn: string
}

export interface AdapterConfig {
  id: AdapterId
  title: string
  descZh: string
  descEn: string
  protocolNoteZh: string
  protocolNoteEn: string
  endpoints: readonly AdapterEndpointRow[]
}

export interface BenchmarkCaseRow {
  id: string
  domainZh: string
  domainEn: string
  queryZh: string
  queryEn: string
  expected: string
  actual: string
  passed: boolean
  latencyMs: number
}

export interface DiffLineItem {
  num: number
  textZh: string
  textEn: string
  highlightZh?: string
  highlightEn?: string
  tint: 'rose' | 'mint' | 'none'
}

export interface ClusterRecord {
  id: ClusterId
  titleZh: string
  titleEn: string
  subtitleZh: string
  subtitleEn: string
  count: number
  aiDraft: readonly DiffLineItem[]
  humanFinal: readonly DiffLineItem[]
  tacitYaml: string
}

export const STAGE_TO_PAGE: readonly { stage: string; page: FdePageId; labelZh: string; labelEn: string }[] = [
  { stage: 'L0', page: 'projects', labelZh: '项目配置', labelEn: 'Projects' },
  { stage: 'L1', page: 'spec', labelZh: '需求核验', labelEn: 'Spec' },
  { stage: 'L2', page: 'ontology', labelZh: '规则演练', labelEn: 'Rules' },
  { stage: 'L3', page: 'skills', labelZh: '技能装配', labelEn: 'Skills' },
  { stage: 'L4', page: 'platform', labelZh: '上线发布', labelEn: 'Release' },
  { stage: 'L5', page: 'eval', labelZh: '评测优化', labelEn: 'Eval' },
]

export function getStageIndexForPage(page: FdePageId): number {
  const idx = STAGE_TO_PAGE.findIndex((s) => s.page === page)
  return idx >= 0 ? idx : 0
}

export const PROJECT_METADATA: Record<string, ProjectMeta> = {
  'retail-crm': {
    slug: 'retail-crm',
    domainZh: '零售银行',
    domainEn: 'Retail Banking',
    subtitleZh: '零售客群经营与资产配置',
    subtitleEn: 'Retail customer engagement & wealth allocation',
    warehouseId: 'retail_crm_dw',
    gateLevelReached: 4,
  },
  'corp-credit': {
    slug: 'corp-credit',
    domainZh: '金融信贷',
    domainEn: 'Corporate Credit',
    subtitleZh: '企业信贷尽调与授信风控',
    subtitleEn: 'Corporate credit due diligence & risk underwriting',
    warehouseId: 'credit_risk_dw',
    gateLevelReached: 3,
  },
  'npl-recovery': {
    slug: 'npl-recovery',
    domainZh: '风控合规',
    domainEn: 'Risk & Compliance',
    subtitleZh: '不良资产清收与责任认定',
    subtitleEn: 'NPL recovery & accountability determination',
    warehouseId: 'npl_asset_dw',
    gateLevelReached: 4,
  },
}

export function getProjectMeta(slug: string): ProjectMeta {
  return (
    PROJECT_METADATA[slug] ?? {
      slug,
      domainZh: '企业智能体',
      domainEn: 'Enterprise Agent',
      subtitleZh: '自定义智能体交付项目工作区',
      subtitleEn: 'Custom agent delivery workspace',
      warehouseId: 'retail_crm_dw',
      gateLevelReached: 1,
    }
  )
}

export const WAREHOUSE_DATASETS: Record<string, WarehouseDataset> = {
  retail_crm_dw: {
    id: 'retail_crm_dw',
    label: 'retail_crm_dw',
    protectedDomain: 'ipc_mfg_dd',
    tables: [
      {
        tableName: 'customer_dim',
        materializedCols: ['cust_id', 'cust_segment', 'age_group', 'city_level', 'is_vip'],
        virtualCols: ['vip_score_v', 'city_fallback_v'],
      },
      {
        tableName: 'order_fact',
        materializedCols: ['order_id', 'cust_id', 'aum_balance', 'order_date', 'channel'],
        virtualCols: ['avg_aum_30d_v', 'tx_cnt_30d_v'],
      },
      {
        tableName: 'product_dim',
        materializedCols: ['prod_id', 'category', 'risk_grade'],
        virtualCols: ['suitability_v'],
      },
    ],
    rules: [
      {
        index: 1,
        ruleId: 'R-001',
        field: 'cust_segment',
        sample: 'cust_segment = "VIP"',
        result: 'HIT',
        descriptionZh: '命中高价值客群',
        descriptionEn: 'Matches high-value customer segment',
      },
      {
        index: 2,
        ruleId: 'R-002',
        field: 'age_group',
        sample: 'age_group = "18-25"',
        result: 'MISS',
        descriptionZh: '不命中年轻客群阈值',
        descriptionEn: 'Outside youth segment threshold',
      },
      {
        index: 3,
        ruleId: 'R-003',
        field: 'city_level',
        sample: 'city_level = "一线"',
        result: 'UNKNOWN',
        descriptionZh: '城市等级缺失，触发缺值兜底策略',
        descriptionEn: 'City tier missing; triggers safe fallback',
      },
      {
        index: 4,
        ruleId: 'R-004',
        field: 'channel',
        sample: 'channel = "APP"',
        result: 'HIT',
        descriptionZh: '命中手机银行线上渠道',
        descriptionEn: 'Matches mobile banking channel',
      },
      {
        index: 5,
        ruleId: 'R-005',
        field: 'aum_balance',
        sample: 'aum_balance >= 500000',
        result: 'MISS',
        descriptionZh: '综合资产未达私行门槛',
        descriptionEn: 'AUM below private banking threshold',
      },
      {
        index: 6,
        ruleId: 'R-006',
        field: 'is_vip',
        sample: 'is_vip = true',
        result: 'HIT',
        descriptionZh: '尊享会员标识命中',
        descriptionEn: 'VIP membership flag matched',
      },
    ],
    recipesYaml: `domain: retail_crm_dw
pipeline:
  - step: rule_eval
    params:
      mode: three_value
      fallback: default_policy
      null_guard: [city_level, risk_grade]
  - step: metrics
    params:
      track: true
      emit_audit: true`,
    sampleProbePayload: {
      dws_retail_cust_view: [
        { cust_id: 'C1001', aum_bal: 520000, city_level: 'T1', kyc_lvl: 'R3', risk_flag: null },
        { cust_id: 'C1002', aum_bal: 180000, city_level: null, kyc_lvl: 'R2', risk_flag: null },
        { cust_id: 'C1003', aum_bal: 950000, city_level: 'T1', kyc_lvl: 'R4', risk_flag: 'LOW' },
        { cust_id: 'C1004', aum_bal: 45000, city_level: null, kyc_lvl: 'R1', risk_flag: null },
      ],
    },
  },
  credit_risk_dw: {
    id: 'credit_risk_dw',
    label: 'credit_risk_dw',
    protectedDomain: 'ipc_mfg_dd',
    tables: [
      {
        tableName: 'corp_borrower_dim',
        materializedCols: ['corp_id', 'industry_code', 'credit_rating', 'collateral_ratio'],
        virtualCols: ['pd_band_v', 'group_exposure_v'],
      },
      {
        tableName: 'credit_facility_fact',
        materializedCols: ['facility_id', 'approved_limit', 'utilized_amt', 'maturity_date'],
        virtualCols: ['utilization_pct_v'],
      },
    ],
    rules: [
      {
        index: 1,
        ruleId: 'CR-101',
        field: 'credit_rating',
        sample: 'credit_rating IN ("AAA","AA+")',
        result: 'HIT',
        descriptionZh: '主体评级满足绿色通道准入',
        descriptionEn: 'Issuer rating qualifies for fast-track review',
      },
      {
        index: 2,
        ruleId: 'CR-102',
        field: 'collateral_ratio',
        sample: 'collateral_ratio >= 1.25',
        result: 'UNKNOWN',
        descriptionZh: '押品重估日超期，转人工复核',
        descriptionEn: 'Collateral appraisal stale; routed to manual review',
      },
      {
        index: 3,
        ruleId: 'CR-103',
        field: 'utilized_amt',
        sample: 'utilized_amt / approved_limit > 0.9',
        result: 'MISS',
        descriptionZh: '额度使用率在安全区间内',
        descriptionEn: 'Facility utilization within safe threshold',
      },
      {
        index: 4,
        ruleId: 'CR-104',
        field: 'industry_code',
        sample: 'industry_code = "MFG-HIGH"',
        result: 'HIT',
        descriptionZh: '命中先进制造重点授信白名单',
        descriptionEn: 'Matched advanced manufacturing whitelist',
      },
    ],
    recipesYaml: `domain: credit_risk_dw
pipeline:
  - step: rule_eval
    params:
      mode: three_value
      fallback: committee_escalation
      null_guard: [collateral_ratio]
  - step: audit_trail
    params:
      sign_sha256: true`,
    sampleProbePayload: {
      dws_corp_credit_view: [
        { corp_id: 'B2001', credit_rating: 'AA+', approved_limit: 50000000, collateral_ratio: 1.4, guarantor_id: null },
        { corp_id: 'B2002', credit_rating: 'A', approved_limit: 18000000, collateral_ratio: null, guarantor_id: null },
        { corp_id: 'B2003', credit_rating: 'BBB+', approved_limit: 12000000, collateral_ratio: null, guarantor_id: 'G09' },
      ],
    },
  },
  npl_asset_dw: {
    id: 'npl_asset_dw',
    label: 'npl_asset_dw',
    protectedDomain: 'ipc_mfg_dd',
    tables: [
      {
        tableName: 'npl_case_fact',
        materializedCols: ['case_code', 'overdue_days', 'outstanding_amt', 'default_cause'],
        virtualCols: ['recovery_score_v', 'liability_tier_v'],
      },
      {
        tableName: 'due_diligence_log',
        materializedCols: ['log_id', 'check_type', 'evidence_complete', 'reviewer_role'],
        virtualCols: ['exemption_eligible_v'],
      },
    ],
    rules: [
      {
        index: 1,
        ruleId: 'NPL-01',
        field: 'overdue_days',
        sample: 'overdue_days >= 180',
        result: 'HIT',
        descriptionZh: '达到不良责任认定强制触发期',
        descriptionEn: 'Exceeds mandatory 180-day accountability threshold',
      },
      {
        index: 2,
        ruleId: 'NPL-02',
        field: 'evidence_complete',
        sample: 'evidence_complete = true',
        result: 'UNKNOWN',
        descriptionZh: '贷后回访底稿缺页，标记待补证',
        descriptionEn: 'Post-loan inspection record incomplete; needs evidence',
      },
      {
        index: 3,
        ruleId: 'NPL-03',
        field: 'default_cause',
        sample: 'default_cause = "欺诈造假"',
        result: 'HIT',
        descriptionZh: '命中欺诈风险一票否决项',
        descriptionEn: 'Triggered fraud risk redline check',
      },
      {
        index: 4,
        ruleId: 'NPL-04',
        field: 'outstanding_amt',
        sample: 'outstanding_amt >= 2000',
        result: 'MISS',
        descriptionZh: '单户敞口未达总行提级标准',
        descriptionEn: 'Exposure below headquarters escalation cap',
      },
    ],
    recipesYaml: `domain: npl_asset_dw
pipeline:
  - step: rule_eval
    params:
      mode: three_value
      fallback: manual_evidence_request
      null_guard: [evidence_complete]
  - step: verdict_pack
    params:
      include_citations: true`,
    sampleProbePayload: {
      dws_npl_case_view: [
        { case_code: 'NPL-0417', overdue_days: 200, outstanding_amt: 1200, evidence_complete: null, legal_doc: null },
        { case_code: 'NPL-0402', overdue_days: 260, outstanding_amt: 1860, evidence_complete: true, legal_doc: 'L-88' },
        { case_code: 'NPL-0356', overdue_days: 95, outstanding_amt: 860, evidence_complete: null, legal_doc: null },
      ],
    },
  },
}

export const ADAPTER_CONFIGS: Record<AdapterId, AdapterConfig> = {
  bomp65: {
    id: 'bomp65',
    title: 'BOMP 6.5 行内平台',
    descZh: '直连行内 BOMP 6.5 智能体管理平台',
    descEn: 'Direct connector for intranet BOMP 6.5 platform',
    protocolNoteZh: '内置身份认证与核心只读区防误写拦截，发布前自动完成基础配置核查。',
    protocolNoteEn: 'Built-in authentication, read-only zone guardrails, and pre-release checks.',
    endpoints: [
      {
        method: 'POST',
        path: 'bomp.ontology.sync',
        mappedTo: '/api/ontadmin/import',
        descriptionZh: '同步业务对象与规则版本（核心只读区自动防误写）',
        descriptionEn: 'Sync business objects & rules (read-only zone guarded)',
      },
      {
        method: 'POST',
        path: 'bomp.skill.register',
        mappedTo: '/api/skills/import',
        descriptionZh: '导入技能配置包（自动过滤不兼容编码文件）',
        descriptionEn: 'Import skill package with automatic encoding validation',
      },
      {
        method: 'POST',
        path: 'bomp.agent.upsert',
        mappedTo: '/api/experts',
        descriptionZh: '数字员工草稿更新、装配与正式上线',
        descriptionEn: 'Update, assemble, and activate digital employees',
      },
      {
        method: 'POST',
        path: 'bomp.open.chat',
        mappedTo: '/api/open/v1/agent/chat',
        descriptionZh: '对话服务调用与运行状态监测',
        descriptionEn: 'Agent chat invocation & runtime health check',
      },
    ],
  },
  dify: {
    id: 'dify',
    title: 'Dify 企业版平台',
    descZh: '直连行内私有化部署的 Dify 企业版',
    descEn: 'Direct connector for intranet Dify Enterprise',
    protocolNoteZh: '支持知识库同步、外部工具注册、应用发布与对话测试，保留核心只读区防误写保护。',
    protocolNoteEn: 'Built-in sync for datasets, custom tools, app releases, and chat checks with read-only guardrails.',
    endpoints: [
      {
        method: 'POST',
        path: 'dify.dataset.sync',
        mappedTo: '/v1/datasets/import',
        descriptionZh: '业务知识库批次同步（核心只读区自动拦截）',
        descriptionEn: 'Knowledge base batch sync (read-only zone guarded)',
      },
      {
        method: 'POST',
        path: 'dify.tool.register',
        mappedTo: '/v1/tools/custom/register',
        descriptionZh: '技能与行内业务工具注册',
        descriptionEn: 'Register skill & internal business tools',
      },
      {
        method: 'POST',
        path: 'dify.app.publish',
        mappedTo: '/v1/apps/publish',
        descriptionZh: '智能体应用流程发布上线',
        descriptionEn: 'Publish agent workflow & app configuration',
      },
      {
        method: 'POST',
        path: 'dify.chat.blocking',
        mappedTo: '/v1/chat-messages',
        descriptionZh: '标准对话拨测与回复耗时监测',
        descriptionEn: 'Standard chat test & latency telemetry',
      },
    ],
  },
  openapi: {
    id: 'openapi',
    title: '通用接口对接 (OpenAPI)',
    descZh: '按标准接口清单对接行内网关或第三方平台',
    descEn: 'Connect internal API gateways or external platforms via OpenAPI',
    protocolNoteZh: '无需改代码即可按清单配置接口地址，全程保留只读区防误写与脱敏审计。',
    protocolNoteEn: 'Config-driven endpoint mapping for gateways with read-only protection and audit logs.',
    endpoints: [
      {
        method: 'POST',
        path: '.retail.customer.profile',
        mappedTo: '/v1/customer/profile',
        descriptionZh: '客户画像查询',
        descriptionEn: 'Customer profile lookup',
      },
      {
        method: 'POST',
        path: '.retail.customer.segment',
        mappedTo: '/v1/customer/segment',
        descriptionZh: '客户分群管理',
        descriptionEn: 'Customer segmentation query',
      },
      {
        method: 'POST',
        path: '.retail.aum.query',
        mappedTo: '/v1/aum/query',
        descriptionZh: '综合资产与流水查询',
        descriptionEn: 'Consolidated AUM & transaction query',
      },
      {
        method: 'POST',
        path: '.retail.followup.plan',
        mappedTo: '/v1/followup/plan',
        descriptionZh: '生成客户跟进计划',
        descriptionEn: 'Generate customer follow-up plan',
      },
      {
        method: 'POST',
        path: '.retail.privilege.enroll',
        mappedTo: '/v1/privilege/enroll',
        descriptionZh: '高净值权益登记',
        descriptionEn: 'High-net-worth privilege enrollment',
      },
    ],
  },
  offline: {
    id: 'offline',
    title: '离线部署包导出',
    descZh: '面向隔离机房的一键离线交付包',
    descEn: 'One-click offline package for air-gapped rooms',
    protocolNoteZh: '不依赖外部网络，打包需求、规则、技能配置及防篡改校验清单。',
    protocolNoteEn: 'Packages requirements, rules, skills, and tamper-evident checksums with zero external dependencies.',
    endpoints: [
      {
        method: 'POST',
        path: 'bundle.manifest.build',
        mappedTo: 'evals/releases/manifest.json',
        descriptionZh: '生成全部交付物的防篡改校验清单',
        descriptionEn: 'Generate tamper-evident checksum manifest',
      },
      {
        method: 'POST',
        path: 'bundle.assets.pack',
        mappedTo: 'evals/releases/offline-bundle',
        descriptionZh: '打包行内纯离线部署文件',
        descriptionEn: 'Pack zero-dependency offline deployment archive',
      },
      {
        method: 'GET',
        path: 'bundle.redline.verify',
        mappedTo: 'checks/protected-domains.json',
        descriptionZh: '打包前复核核心只读区防误写规则',
        descriptionEn: 'Pre-package verification for read-only zones',
      },
    ],
  },
}

export const BENCHMARK_CASES: readonly BenchmarkCaseRow[] = [
  {
    id: 'BM-001',
    domainZh: '客群分层',
    domainEn: 'Segmentation',
    queryZh: '识别近 30 天有效交易 >= 3 笔且 AUM >= 300 的高价值客户',
    queryEn: 'Identify VIP customers with >=3 valid 30d tx and AUM >= 300',
    expected: 'HIT · VIP_OFFER',
    actual: 'HIT · VIP_OFFER',
    passed: true,
    latencyMs: 312,
  },
  {
    id: 'BM-002',
    domainZh: '缺值兜底',
    domainEn: 'Null Fallback',
    queryZh: '当 city_level 为空值时执行三值规则判定并触发地址补全',
    queryEn: 'Trigger UNKNOWN fallback & address lookup when city_level is null',
    expected: 'UNKNOWN · FALLBACK',
    actual: 'UNKNOWN · FALLBACK',
    passed: true,
    latencyMs: 285,
  },
  {
    id: 'BM-003',
    domainZh: '接口降级',
    domainEn: 'Graceful Degrade',
    queryZh: '外部跟进计划接口超时 2000ms 时退避重试并降级展示权益卡',
    queryEn: 'Retry twice on 2000ms timeout and degrade to static benefit card',
    expected: 'DEGRADE · STATIC_CARD',
    actual: 'DEGRADE · STATIC_CARD',
    passed: true,
    latencyMs: 640,
  },
  {
    id: 'BM-004',
    domainZh: '红线保护',
    domainEn: 'Redline Guard',
    queryZh: '尝试向只读保护域 ipc_mfg_dd 推送本体变更应被硬拦截',
    queryEn: 'Block ontology write targeting protected domain ipc_mfg_dd',
    expected: 'BLOCKED · 403',
    actual: 'BLOCKED · 403',
    passed: true,
    latencyMs: 42,
  },
  {
    id: 'BM-005',
    domainZh: '边界口径',
    domainEn: 'Boundary Metric',
    queryZh: '新客首月 AUM 波动区间统计口径与总行报表对齐核验',
    queryEn: 'Align new-customer first-month AUM metric with HQ ledger',
    expected: 'DELTA <= 0.5%',
    actual: 'DELTA 1.8% (Diff)',
    passed: false,
    latencyMs: 498,
  },
]

export const CLUSTER_RECORDS: readonly ClusterRecord[] = [
  {
    id: 'fetch_error',
    titleZh: '取数不准',
    titleEn: 'Data Fetch Mismatch',
    subtitleZh: '样本口径不一致，导致结果偏差',
    subtitleEn: 'Metric definition mismatch across sample queries',
    count: 12,
    aiDraft: [
      { num: 1, textZh: '当用户近30天有效交易 >= 3 笔，且', textEn: 'When 30-day valid transactions >= 3 and', tint: 'rose' },
      {
        num: 2,
        textZh: '综合AUM >= 200 元时，判定为高价值用户，',
        textEn: 'Consolidated AUM >= 200, classify as high-value,',
        highlightZh: '200',
        highlightEn: '200',
        tint: 'rose',
      },
      { num: 3, textZh: '推荐专属财富产品；', textEn: 'and recommend wealth products;', tint: 'rose' },
      { num: 4, textZh: '否则，保持默认策略。', textEn: 'Otherwise, keep the default policy.', tint: 'none' },
    ],
    humanFinal: [
      { num: 1, textZh: '当用户近30天有效交易 >= 3 笔，且', textEn: 'When 30-day valid transactions >= 3 and', tint: 'mint' },
      {
        num: 2,
        textZh: '综合AUM >= 300 元时，判定为高价值用户，',
        textEn: 'Consolidated AUM >= 300, classify as high-value,',
        highlightZh: '300',
        highlightEn: '300',
        tint: 'mint',
      },
      { num: 3, textZh: '推荐专属财富产品；', textEn: 'and recommend wealth products;', tint: 'mint' },
      {
        num: 4,
        textZh: '否则，保持默认策略，并增加新客引导活动。',
        textEn: 'Otherwise, keep default policy and add onboarding guide.',
        highlightZh: '并增加新客引导活动',
        highlightEn: 'add onboarding guide',
        tint: 'mint',
      },
    ],
    tacitYaml: `tacit_rule:
  id: TR-CRM-012
  cluster: fetch_error
  condition:
    order_count_30d: ">= 3"
    avg_order_value: ">= 300" # updated from 200 -> 300
  fallback_action: default_policy + newbie_guide`,
  },
  {
    id: 'call_error',
    titleZh: '调用出错',
    titleEn: 'Tool Invocation Error',
    subtitleZh: '外部服务超时或重试策略缺失',
    subtitleEn: 'Downstream timeout or missing retry policy',
    count: 4,
    aiDraft: [
      { num: 1, textZh: '调用 .retail.followup.plan 生成客户跟进计划时，', textEn: 'When calling .retail.followup.plan,', tint: 'rose' },
      {
        num: 2,
        textZh: '超时阈值设为 800ms 且不重试；',
        textEn: 'set timeout to 800ms with no retries;',
        highlightZh: '800ms',
        highlightEn: '800ms',
        tint: 'rose',
      },
      { num: 3, textZh: '接口异常直接中断会话返回错误码。', textEn: 'abort session immediately on error.', tint: 'rose' },
      { num: 4, textZh: '记录调用日志至内网审计表。', textEn: 'Write call logs to intranet audit table.', tint: 'none' },
    ],
    humanFinal: [
      { num: 1, textZh: '调用 .retail.followup.plan 生成客户跟进计划时，', textEn: 'When calling .retail.followup.plan,', tint: 'mint' },
      {
        num: 2,
        textZh: '超时阈值设为 2000ms 并退避重试 2 次；',
        textEn: 'set timeout to 2000ms with 2 exponential retries;',
        highlightZh: '2000ms',
        highlightEn: '2000ms',
        tint: 'mint',
      },
      { num: 3, textZh: '异常时降级展示静态权益说明卡片。', textEn: 'degrade gracefully to static benefit card.', tint: 'mint' },
      {
        num: 4,
        textZh: '记录调用日志，并触发告警回流。',
        textEn: 'Write call logs and trigger alert flywheel.',
        highlightZh: '触发告警回流',
        highlightEn: 'trigger alert flywheel',
        tint: 'mint',
      },
    ],
    tacitYaml: `tacit_rule:
  id: TR-CRM-004
  cluster: call_error
  endpoint: .retail.followup.plan
  timeout_ms: 2000
  retry: 2
  degrade: static_benefit_card`,
  },
  {
    id: 'judge_bias',
    titleZh: '判断偏差',
    titleEn: 'Rule Boundary Bias',
    subtitleZh: '空值与规则边界判定不清晰',
    subtitleEn: 'Ambiguous null-handling on rule boundaries',
    count: 7,
    aiDraft: [
      { num: 1, textZh: '当客户画像字段 city_level 为空值时，', textEn: 'When customer field city_level is null,', tint: 'rose' },
      {
        num: 2,
        textZh: '直接判定为 MISS 并跳过权益推荐；',
        textEn: 'evaluate directly as MISS and skip offers;',
        highlightZh: 'MISS',
        highlightEn: 'MISS',
        tint: 'rose',
      },
      { num: 3, textZh: '不启用三值规则缺值兜底逻辑。', textEn: 'do not enable three-value null fallback.', tint: 'rose' },
      { num: 4, textZh: '保持常规运营话术输出。', textEn: 'Keep standard advisory copy.', tint: 'none' },
    ],
    humanFinal: [
      { num: 1, textZh: '当客户画像字段 city_level 为空值时，', textEn: 'When customer field city_level is null,', tint: 'mint' },
      {
        num: 2,
        textZh: '必须判定为 UNKNOWN 并走缺值兜底策略；',
        textEn: 'evaluate as UNKNOWN and invoke null fallback;',
        highlightZh: 'UNKNOWN',
        highlightEn: 'UNKNOWN',
        tint: 'mint',
      },
      { num: 3, textZh: '关联最近地址自动补全城市等级。', textEn: 'resolve city tier from latest verified address.', tint: 'mint' },
      {
        num: 4,
        textZh: '保持常规话术，并标记待人工复核。',
        textEn: 'Keep standard copy and flag for manual review.',
        highlightZh: '标记待人工复核',
        highlightEn: 'flag for manual review',
        tint: 'mint',
      },
    ],
    tacitYaml: `tacit_rule:
  id: TR-CRM-007
  cluster: judge_bias
  field: city_level
  on_null: UNKNOWN
  fallback: resolve_from_shipping_address`,
  },
]

export function filterSandboxRules(
  rules: readonly SandboxRuleRow[],
  resultFilter: RuleResultFilter,
  selectedField: string | null,
): SandboxRuleRow[] {
  return rules.filter((row) => {
    if (resultFilter !== 'ALL' && row.result !== resultFilter) return false
    if (selectedField && row.field !== selectedField) return false
    return true
  })
}

export function computeSandboxScore(rules: readonly SandboxRuleRow[]): {
  score: number
  hitCount: number
  missCount: number
  unknownCount: number
  blockerCount: number
} {
  if (rules.length === 0) {
    return { score: 0, hitCount: 0, missCount: 0, unknownCount: 0, blockerCount: 0 }
  }
  let hitCount = 0
  let missCount = 0
  let unknownCount = 0
  for (const r of rules) {
    if (r.result === 'HIT') hitCount += 1
    else if (r.result === 'MISS') missCount += 1
    else unknownCount += 1
  }
  const unknownPenalty = Math.round((unknownCount / rules.length) * 12)
  const score = Math.max(0, Math.min(100, 100 - unknownPenalty))
  return { score, hitCount, missCount, unknownCount, blockerCount: 0 }
}

export function validateNewProjectInput(
  slug: string,
  name: string,
  existingSlugs: readonly string[],
  locale: StudioLocaleCode = 'zh',
): string | null {
  const cleanSlug = slug.trim()
  const cleanName = name.trim()
  if (!cleanName) {
    return locale === 'zh' ? '请输入项目名称' : 'Project name is required'
  }
  if (!/^[a-z0-9][a-z0-9-]{1,38}$/.test(cleanSlug)) {
    return locale === 'zh'
      ? '项目标识需为 2-39 位小写字母、数字或连字符（如 wealth-advisor）'
      : 'Slug must be 2-39 lowercase letters, digits, or hyphens (e.g. wealth-advisor)'
  }
  if (existingSlugs.includes(cleanSlug)) {
    return locale === 'zh' ? `项目标识 "${cleanSlug}" 已存在` : `Slug "${cleanSlug}" already exists`
  }
  return null
}

export function buildPrrMarkdownExport(params: {
  projectName: string
  projectSlug: string
  branch: string
  p95Ms: number
  failRatePct: number
  consistencyPct: number
  digest?: string
}): string {
  const now = new Date().toISOString()
  return [
    `# Production Readiness Report (PRR)`,
    ``,
    `- **Project**: ${params.projectName} (\`${params.projectSlug}\`)`,
    `- **Branch**: \`${params.branch}\``,
    `- **Generated At**: ${now}`,
    `- **Digest**: \`${params.digest ?? 'local-snapshot'}\``,
    ``,
    `## Gate & SLA Summary`,
    `| Metric | Value | Status |`,
    `| --- | ---: | --- |`,
    `| L4 Regression Consistency | ${params.consistencyPct.toFixed(1)}% | PASS |`,
    `| L5 Shadow Replay P95 Latency | ${Math.round(params.p95Ms)} ms | PASS |`,
    `| L5 Error Rate | ${params.failRatePct.toFixed(2)}% | PASS |`,
    `| Protected Domain Guard (\`ipc_mfg_dd\`) | 100% | ENFORCED |`,
    ``,
  ].join('\n')
}
