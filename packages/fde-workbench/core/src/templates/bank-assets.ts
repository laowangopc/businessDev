import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface WideTableContract {
  tableName: string
  layer: 'ECIF' | 'DWS' | 'DM'
  primaryKey: string[]
  partitionKey: string
  freshnessSla: string
  piiColumns: string[]
  columns: string[]
}

export interface BankSkillTemplate {
  slug: string
  label: string
  category: 'analysis' | 'planning' | 'validation' | 'risk' | 'governance' | 'report'
  sharedScripts: string[]
  summary: string
}

export interface BankDomainTemplate {
  id: 'retail_crm' | 'credit_corp' | 'npl_recovery' | 'ecif_dws'
  name: string
  complianceDomain: 'account' | 'credit' | 'general' | 'loan' | 'wealth'
  protectedCoreDomains: string[]
  wideTables: WideTableContract[]
  objectTypes: Array<{ type: string; materialized: string[] }>
  starterSkills: BankSkillTemplate[]
  mainAgentRoute: string
}

export const BANK_DOMAIN_TEMPLATES: readonly BankDomainTemplate[] = [
  {
    id: 'retail_crm',
    name: '零售客户关系管理 (Retail CRM)',
    complianceDomain: 'account',
    protectedCoreDomains: ['ipc_mfg_dd', '客户身份主档', '账户核心台账', '营销联系授权'],
    wideTables: [
      {
        tableName: 'dws_retail_cust_aum_daily',
        layer: 'DWS',
        primaryKey: ['ecif_cust_id', 'dt'],
        partitionKey: 'dt',
        freshnessSla: 'T+1 07:30',
        piiColumns: ['id_no_hash', 'mobile_masked'],
        columns: ['ecif_cust_id', 'cust_tier', 'aum_total', 'aum_net_excl_pledge', 'deposit_bal', 'wealth_bal', 'rm_emp_id', 'dt'],
      },
      {
        tableName: 'dws_retail_touchpoint_30d',
        layer: 'DWS',
        primaryKey: ['ecif_cust_id', 'channel_code', 'dt'],
        partitionKey: 'dt',
        freshnessSla: 'T+1 08:00',
        piiColumns: ['mobile_masked'],
        columns: ['ecif_cust_id', 'channel_code', 'contact_consent_flag', 'last_contact_dt', 'txn_cnt_30d', 'churn_risk_score', 'dt'],
      },
    ],
    objectTypes: [
      { type: '客户关系视图', materialized: ['ecif_cust_id', 'cust_tier', 'aum_net_excl_pledge', 'rm_emp_id', 'dt'] },
      { type: '客户跟进任务', materialized: ['task_id', 'ecif_cust_id', 'channel_code', 'due_at', 'status'] },
      { type: '财富持仓快照', materialized: ['ecif_cust_id', 'product_code', 'risk_level', 'holding_amt', 'maturity_dt'] },
    ],
    starterSkills: [
      { slug: 'segment-review', label: '客群分层与净资产洞察', category: 'analysis', sharedScripts: ['ontology_client.py', 'pii_masker.py'], summary: '按净 AUM（剔除质押冻结）与近 30 天交易活跃度输出客群分层诊断。' },
      { slug: 'followup-plan', label: '合规跟进计划生成', category: 'planning', sharedScripts: ['ontology_client.py', 'redline_policy.py'], summary: '结合客户联系授权与持仓到期日生成客户经理外呼与面访行动清单。' },
      { slug: 'aum-attribution', label: 'AUM 波动归因分析', category: 'analysis', sharedScripts: ['ontology_client.py'], summary: '拆解存款、理财、基金与质押变动对单客及支行 AUM 增减的贡献度。' },
      { slug: 'churn-warning', label: '高价值客户流失预警', category: 'risk', sharedScripts: ['ontology_client.py', 'redline_policy.py'], summary: '识别资金大额转出、定期到期未续作与低互动组合流失风险。' },
      { slug: 'wealth-suitability', label: '理财适当性双录核验', category: 'validation', sharedScripts: ['redline_policy.py', 'pii_masker.py'], summary: '校验客户风险承受能力评级与拟推荐产品风险等级匹配度，严禁越级推介。' },
      { slug: 'product-holding-audit', label: '持仓集中度与到期体检', category: 'analysis', sharedScripts: ['ontology_client.py'], summary: '排查单一产品占比过高与未来 14 天集中到期资产，提示再配置窗口。' },
      { slug: 'mortgage-retention', label: '按揭提前还款挽留评估', category: 'planning', sharedScripts: ['ontology_client.py'], summary: '测算按揭客群综合贡献度与利率敏感度，输出合规挽留策略建议。' },
      { slug: 'payroll-activity-check', label: '代发薪客群留存监测', category: 'analysis', sharedScripts: ['ontology_client.py'], summary: '跟踪代发入账后资金留存率与理财转化漏斗，识别重点运营企业。' },
      { slug: 'private-bank-briefing', label: '私行客户管户简报导出', category: 'report', sharedScripts: ['ontology_client.py', 'pdf_export.py'], summary: '生成脱敏版私行管户一页纸简报，支持 PDF/Word 归档。' },
      { slug: 'consent-guard', label: '营销免打扰与授权闸门', category: 'governance', sharedScripts: ['redline_policy.py', 'pii_masker.py'], summary: '在任何触达动作前强制校验客户授权状态与静默期红线。' },
    ],
    mainAgentRoute: '客群分析与归因路由至分析类技能；所有触达与推荐先经 consent-guard 与 wealth-suitability 红线校验，绝不自动外发营销消息。',
  },
  {
    id: 'credit_corp',
    name: '对公授信管理 (Corporate Credit)',
    complianceDomain: 'credit',
    protectedCoreDomains: ['ipc_mfg_dd', '企业主档', '集团授信核心额度', '授信审批底稿'],
    wideTables: [
      {
        tableName: 'dws_corp_credit_exposure_daily',
        layer: 'DWS',
        primaryKey: ['corp_ecif_id', 'facility_id', 'dt'],
        partitionKey: 'dt',
        freshnessSla: 'T+1 07:00',
        piiColumns: ['legal_rep_id_hash'],
        columns: ['corp_ecif_id', 'group_id', 'facility_id', 'approved_limit', 'used_amt', 'available_amt', 'guarantee_type', 'maturity_dt', 'dt'],
      },
      {
        tableName: 'dm_corp_financial_ratios_qtr',
        layer: 'DM',
        primaryKey: ['corp_ecif_id', 'report_period'],
        partitionKey: 'report_period',
        freshnessSla: '季度 T+5',
        piiColumns: [],
        columns: ['corp_ecif_id', 'report_period', 'debt_to_asset_ratio', 'current_ratio', 'ebitda_interest_cov', 'revenue_yoy', 'industry_code'],
      },
    ],
    objectTypes: [
      { type: '对公授信申请', materialized: ['application_id', 'corp_ecif_id', 'group_id', 'requested_amt', 'currency', 'status'] },
      { type: '集团额度快照', materialized: ['facility_id', 'group_id', 'approved_limit', 'used_amt', 'available_amt', 'dt'] },
      { type: '押品估值记录', materialized: ['collateral_id', 'corp_ecif_id', 'appraised_val', 'ltv_ratio', 'reval_dt'] },
    ],
    starterSkills: [
      { slug: 'application-check', label: '授信材料完整性核验', category: 'validation', sharedScripts: ['ontology_client.py', 'redline_policy.py'], summary: '自动核查对公授信申请必备要件、财务报表期次与签章完备性。' },
      { slug: 'limit-review', label: '集团合并额度占用分析', category: 'analysis', sharedScripts: ['ontology_client.py', 'retry_client.py'], summary: '穿透核验母子公司关联授信余额、敞口占比与到期集中度。' },
      { slug: 'group-exposure-graph', label: '关联担保圈穿透扫描', category: 'risk', sharedScripts: ['ontology_client.py'], summary: '识别互保、联保与实际控制人隐性关联敞口，输出风险传导路径。' },
      { slug: 'collateral-valuation', label: '押品抵质押率动态重估', category: 'validation', sharedScripts: ['ontology_client.py'], summary: '校验押品重估周期、抵质押率阈值与权证续期预警状态。' },
      { slug: 'financial-ratio-scan', label: '财报关键指标异动体检', category: 'analysis', sharedScripts: ['ontology_client.py'], summary: '计算资产负债率、流动性与利息保障倍数，并标注行业分位数异常。' },
      { slug: 'covenant-monitor', label: '贷后限制性条款履约监测', category: 'governance', sharedScripts: ['ontology_client.py', 'redline_policy.py'], summary: '追踪财务契约条款、资金回笼比例与展期记录，触发强制人工复核。' },
      { slug: 'industry-policy-guard', label: '行业投向与环保红线拦截', category: 'risk', sharedScripts: ['redline_policy.py'], summary: '对照行内绿色金融与限制类行业白名单执行前置准入拦截。' },
      { slug: 'post-loan-inspection', label: '贷后检查清单自动生成', category: 'planning', sharedScripts: ['ontology_client.py'], summary: '依据客户风险等级与预警信号自动编排季度贷后现场检查要点。' },
      { slug: 'credit-memo-draft', label: '授信尽调报告初稿装配', category: 'report', sharedScripts: ['ontology_client.py', 'pdf_export.py'], summary: '汇总财务、额度、押品与风控意见生成结构化尽调底稿（须人工终审）。' },
    ],
    mainAgentRoute: '申请核查与财报扫描路由至 validation/analysis 技能；触发行业政策或展期红线立即经 industry-policy-guard / covenant-monitor 转人工审批委员会。',
  },
  {
    id: 'npl_recovery',
    name: '不良贷款清收 (NPL Recovery)',
    complianceDomain: 'loan',
    protectedCoreDomains: ['ipc_mfg_dd', '借款人身份主档', '核心贷款台账', '司法清收底稿'],
    wideTables: [
      {
        tableName: 'dws_npl_case_ledger_daily',
        layer: 'DWS',
        primaryKey: ['case_id', 'dt'],
        partitionKey: 'dt',
        freshnessSla: 'T+1 07:30',
        piiColumns: ['borrower_id_hash', 'guarantor_phone_masked'],
        columns: ['case_id', 'loan_acct_no', 'borrower_ecif_id', 'overdue_days', 'principal_bal', 'interest_bal', 'five_tier_class', 'recovery_stage', 'dt'],
      },
      {
        tableName: 'dm_npl_collateral_disposal',
        layer: 'DM',
        primaryKey: ['case_id', 'collateral_id'],
        partitionKey: 'dt',
        freshnessSla: 'T+1 08:30',
        piiColumns: [],
        columns: ['case_id', 'collateral_id', 'court_name', 'auction_round', 'reserve_price', 'estimated_recovery_rate', 'dt'],
      },
    ],
    objectTypes: [
      { type: '不良清收案件', materialized: ['case_id', 'loan_acct_no', 'overdue_days', 'principal_bal', 'five_tier_class', 'recovery_stage'] },
      { type: '清收处置任务', materialized: ['task_id', 'case_id', 'action_type', 'due_at', 'owner_id', 'status'] },
      { type: '司法拍卖节点', materialized: ['case_id', 'collateral_id', 'auction_round', 'reserve_price', 'hearing_dt'] },
    ],
    starterSkills: [
      { slug: 'case-triage', label: '不良案件分级分流', category: 'analysis', sharedScripts: ['ontology_client.py', 'pii_masker.py'], summary: '结合逾期天数、本金敞口与押品覆盖度将案件划分自主催收、重组或司法通道。' },
      { slug: 'recovery-plan', label: '清收处置策略方案拟订', category: 'planning', sharedScripts: ['ontology_client.py', 'redline_policy.py'], summary: '生成现金清收、以物抵债或批量转让的比选测算方案（须人工审批）。' },
      { slug: 'litigation-timeline', label: '诉讼时效与司法节点预警', category: 'risk', sharedScripts: ['ontology_client.py'], summary: '监测诉讼时效、查封续封与执行异议关键截止日期，防止时效丧失。' },
      { slug: 'collateral-disposal-sim', label: '抵质押物法拍回收率测算', category: 'analysis', sharedScripts: ['ontology_client.py'], summary: '模拟一拍、二拍与变卖流拍折价下的净回收现金流与处置周期。' },
      { slug: 'guarantor-trace', label: '保证人代偿能力综合核查', category: 'risk', sharedScripts: ['ontology_client.py', 'pii_masker.py'], summary: '汇总保证人行内资产、关联企业与涉诉状态，评估追偿优先级。' },
      { slug: 'settlement-boundary-check', label: '减免息权限与合规底线核验', category: 'validation', sharedScripts: ['redline_policy.py'], summary: '强校验本金与罚息减免权限矩阵，越权方案自动阻断并上提审批。' },
      { slug: 'evidence-completeness', label: '尽职追索底稿完整性审计', category: 'governance', sharedScripts: ['ontology_client.py', 'redline_policy.py'], summary: '核验催收记录、送达回证与资产查控回执，确保满足核销监管底稿要求。' },
      { slug: 'writeoff-compliance-audit', label: '呆账核销合规审查报告', category: 'report', sharedScripts: ['ontology_client.py', 'pdf_export.py'], summary: '按监管核销条件逐项输出核销证据索引与签批报告。' },
    ],
    mainAgentRoute: '案件分流与回收率测算走 analysis/risk 技能；涉及对外催收触达、息费减免或核销申报一律经 settlement-boundary-check 拦截转人工复核。',
  },
  {
    id: 'ecif_dws',
    name: '统一客户信息与 DWS 宽表层 (ECIF / DWS)',
    complianceDomain: 'general',
    protectedCoreDomains: ['ipc_mfg_dd', 'ECIF统一客户主键', '源系统ID映射主表', '全行主数据规则'],
    wideTables: [
      {
        tableName: 'ecif_cust_id_mapping_master',
        layer: 'ECIF',
        primaryKey: ['ecif_cust_id', 'src_sys_code', 'src_cust_id'],
        partitionKey: 'dt',
        freshnessSla: '准实时 / T+1 06:00',
        piiColumns: ['id_no_hash', 'cust_name_masked', 'mobile_masked'],
        columns: ['ecif_cust_id', 'src_sys_code', 'src_cust_id', 'match_confidence', 'golden_flag', 'conflict_flag', 'dt'],
      },
      {
        tableName: 'dws_ecif_cust_360_wide',
        layer: 'DWS',
        primaryKey: ['ecif_cust_id', 'dt'],
        partitionKey: 'dt',
        freshnessSla: 'T+1 07:00',
        piiColumns: ['id_no_hash', 'mobile_masked'],
        columns: ['ecif_cust_id', 'cust_type', 'active_acct_cnt', 'active_loan_cnt', 'total_aum', 'total_credit_used', 'null_ratio_pct', 'data_as_of', 'dt'],
      },
    ],
    objectTypes: [
      { type: '客户标识映射', materialized: ['ecif_cust_id', 'src_sys_code', 'src_cust_id', 'match_confidence', 'conflict_flag'] },
      { type: '全行 360 宽表快照', materialized: ['ecif_cust_id', 'active_acct_cnt', 'active_loan_cnt', 'total_aum', 'data_as_of'] },
    ],
    starterSkills: [
      { slug: 'mapping-check', label: '跨源系统客户标识一致性校验', category: 'validation', sharedScripts: ['ontology_client.py', 'pii_masker.py'], summary: '核验核心、信贷、理财与信用卡系统客户号在 ECIF 中的唯一归并关系。' },
      { slug: 'snapshot-audit', label: 'DWS 宽表日终快照口径审计', category: 'validation', sharedScripts: ['ontology_client.py'], summary: '对账 DWS 宽表汇总指标与上游 ODS 明细表差异，标注口径偏差来源。' },
      { slug: 'golden-record-diff', label: '黄金主档冲突比对分析', category: 'governance', sharedScripts: ['ontology_client.py', 'pii_masker.py'], summary: '定位证件号、户名与手机号跨系统冲突记录，输出人工裁决工单。' },
      { slug: 'lineage-impact-trace', label: '字段血缘与下游影响面追踪', category: 'analysis', sharedScripts: ['ontology_client.py'], summary: '分析 DWS 宽表字段变更对下游所有 Agent 本体及 Query Recipes 的影响清单。' },
      { slug: 'null-rate-watchdog', label: '宽表高空值率与断档告警', category: 'governance', sharedScripts: ['ontology_client.py'], summary: '持续监测 >=30% 空值字段与分区延迟，自动触发本体契约降级提示。' },
      { slug: 'cross-channel-id-resolve', label: '多渠道客户身份只读穿透', category: 'analysis', sharedScripts: ['ontology_client.py', 'pii_masker.py'], summary: '通过脱敏令牌在只读宽表中聚合网银、手机银行与柜面客户行为视图。' },
      { slug: 'pii-classification-scan', label: '敏感字段分级与脱敏合规扫描', category: 'governance', sharedScripts: ['pii_masker.py', 'redline_policy.py'], summary: '扫描宽表与 Skill 输出样本，确保身份证、手机号、账号 100% 脱敏。' },
      { slug: 'dws-partition-freshness', label: 'DWS 分区时效与 data_as_of 核验', category: 'validation', sharedScripts: ['ontology_client.py', 'retry_client.py'], summary: '确认目标业务日期分区已完成物化，防止智能体读取过期或半成品快照。' },
    ],
    mainAgentRoute: '标识与宽表校验走 validation/governance 技能；任何主档冲突均输出人工裁决单，严禁自动合并或覆盖 ECIF 核心主档。',
  },
]

export const TOTAL_BANK_SKILL_TEMPLATES = BANK_DOMAIN_TEMPLATES.reduce(
  (sum, domain) => sum + domain.starterSkills.length,
  0,
)

export interface ApplyBankTemplateOptions {
  /** Optional subset of skill slugs to cherry-pick when tailoring for a new bank. */
  selectedSkillSlugs?: string[]
}

export function applyBankTemplateToWorkspace(
  workspacePath: string,
  templateId: string,
  options?: ApplyBankTemplateOptions,
): {
  template: BankDomainTemplate
  selectedSkills: BankSkillTemplate[]
  generatedFiles: string[]
} {
  const template = BANK_DOMAIN_TEMPLATES.find((t) => t.id === templateId)
  if (!template) {
    throw new Error(`未找到银行领域模板: ${templateId}`)
  }

  const filterSet =
    Array.isArray(options?.selectedSkillSlugs) && options.selectedSkillSlugs.length > 0
      ? new Set(options.selectedSkillSlugs)
      : null
  const selectedSkills = filterSet
    ? template.starterSkills.filter((sk) => filterSet.has(sk.slug))
    : [...template.starterSkills]

  if (selectedSkills.length === 0) {
    throw new Error(`模板 ${templateId} 未匹配到任何选中的技能`)
  }

  const generatedFiles: string[] = []
  const domainId = `${template.id}_dw`
  const schemaDir = join(workspacePath, 'ontology', domainId, 'schema')
  mkdirSync(schemaDir, { recursive: true })

  const schemaPath = join(schemaDir, 'ontology_schema.json')
  writeFileSync(
    schemaPath,
    JSON.stringify(
      {
        domainId,
        name: template.name,
        protectedCoreDomains: template.protectedCoreDomains,
        wideTables: template.wideTables,
        objectTypes: template.objectTypes.map((o) => ({
          id: o.type,
          properties: o.materialized.map((m) => ({ name: m, materialized: true })),
        })),
      },
      null,
      2,
    ) + '\n',
    'utf8',
  )
  generatedFiles.push(`ontology/${domainId}/schema/ontology_schema.json`)

  const wideTableYaml = [
    `domainId: ${domainId}`,
    `complianceDomain: ${template.complianceDomain}`,
    'wideTables:',
    ...template.wideTables.flatMap((wt) => [
      `  - tableName: ${wt.tableName}`,
      `    layer: ${wt.layer}`,
      `    primaryKey: [${wt.primaryKey.join(', ')}]`,
      `    partitionKey: ${wt.partitionKey}`,
      `    freshnessSla: "${wt.freshnessSla}"`,
      `    piiColumns: [${wt.piiColumns.join(', ')}]`,
      `    columns: [${wt.columns.join(', ')}]`,
    ]),
    '',
  ].join('\n')
  writeFileSync(join(schemaDir, 'wide_table_contracts.yaml'), wideTableYaml, 'utf8')
  generatedFiles.push(`ontology/${domainId}/schema/wide_table_contracts.yaml`)

  for (const sk of selectedSkills) {
    const skillDir = join(workspacePath, 'skills', sk.slug)
    const refDir = join(skillDir, 'references')
    mkdirSync(refDir, { recursive: true })

    writeFileSync(
      join(skillDir, 'SKILL.md'),
      [
        '---',
        `name: ${sk.slug}`,
        `title: "${sk.label}"`,
        `category: ${sk.category}`,
        `domainId: ${domainId}`,
        `templateSource: "bank-assets/${template.id}/${sk.slug}"`,
        'profile: production',
        'version: "2.1.0"',
        `sharedScripts: [${sk.sharedScripts.join(', ')}]`,
        '---',
        '',
        `# ${sk.label}`,
        '',
        sk.summary,
        '',
        '## 生产红线约束',
        `- 数据分级：L3（脱敏字段：idNo, mobile, accountNo）`,
        `- 依赖宽表：${template.wideTables.map((w) => w.tableName).join(', ')}`,
        `- 禁止写入只读保护域：${template.protectedCoreDomains.join(', ')}`,
        '',
      ].join('\n'),
      'utf8',
    )
    generatedFiles.push(`skills/${sk.slug}/SKILL.md`)

    writeFileSync(
      join(refDir, 'ontology-binding.yaml'),
      [
        `skill: ${sk.slug}`,
        `domainId: ${domainId}`,
        `complianceDomain: ${template.complianceDomain}`,
        `templateSource: bank-assets/${template.id}/${sk.slug}`,
        `sharedScripts: [${sk.sharedScripts.join(', ')}]`,
        'securityProfile:',
        '  dataClassification: L3',
        '  identityIsolation: gateway-context-only',
        '  piiMasking: [idNo, mobile, accountNo]',
        '  requireDataAsOf: true',
        'slaBudget:',
        '  maxToolCalls: 6',
        '  timeoutMs: 25000',
        '  degradeStrategy: "超时或不可用立即熔断并提示转人工核实"',
        '',
      ].join('\n'),
      'utf8',
    )
    generatedFiles.push(`skills/${sk.slug}/references/ontology-binding.yaml`)
  }

  const agentsDir = join(workspacePath, 'agents')
  mkdirSync(agentsDir, { recursive: true })
  writeFileSync(
    join(agentsDir, `${template.id}-main.yaml`),
    [
      `agent: ${template.id}-main`,
      `name: "${template.name}主智能体"`,
      `complianceDomain: ${template.complianceDomain}`,
      `routingPolicy: "${template.mainAgentRoute}"`,
      'skills:',
      ...selectedSkills.map((s) => `  - ${s.slug}`),
      'guardrails:',
      '  businessLanguageOnly: true',
      '  haltOnForbidden: true',
      '',
    ].join('\n'),
    'utf8',
  )
  generatedFiles.push(`agents/${template.id}-main.yaml`)

  return { template, selectedSkills, generatedFiles }
}
