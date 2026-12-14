import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface BankDomainTemplate {
  id: 'retail_crm' | 'credit_corp' | 'npl_recovery' | 'ecif_dws'
  name: string
  complianceDomain: 'account' | 'credit' | 'general' | 'loan' | 'wealth'
  protectedCoreDomains: string[]
  objectTypes: Array<{ type: string; materialized: string[] }>
  starterSkills: Array<{ slug: string; label: string; category: string }>
  mainAgentRoute: string
}

export const BANK_DOMAIN_TEMPLATES: readonly BankDomainTemplate[] = [
  {
    id: 'retail_crm',
    name: '零售客户关系管理',
    complianceDomain: 'account',
    protectedCoreDomains: ['客户身份', '账户主档', '联系授权'],
    objectTypes: [
      { type: '客户关系视图', materialized: ['customerRef', 'segment', 'relationshipManagerRef', 'asOfDate'] },
      { type: '客户跟进任务', materialized: ['taskId', 'customerRef', 'channel', 'dueAt', 'status'] },
    ],
    starterSkills: [
      { slug: 'segment-review', label: '客户分群分析', category: 'analysis' },
      { slug: 'followup-plan', label: '生成跟进计划', category: 'planning' },
    ],
    mainAgentRoute: '分群分析路由至 segment-review；跟进请求先核验联系授权，再路由至 followup-plan，不自动触达客户。',
  },
  {
    id: 'credit_corp',
    name: '对公授信管理',
    complianceDomain: 'credit',
    protectedCoreDomains: ['企业身份', '授信额度', '审批记录'],
    objectTypes: [
      { type: '授信申请', materialized: ['applicationId', 'enterpriseRef', 'requestedAmount', 'currency', 'status'] },
      { type: '额度快照', materialized: ['facilityRef', 'enterpriseRef', 'approvedLimit', 'usedAmount', 'currency', 'asOfDate'] },
    ],
    starterSkills: [
      { slug: 'application-check', label: '核查申请完整性', category: 'validation' },
      { slug: 'limit-review', label: '分析额度占用', category: 'analysis' },
    ],
    mainAgentRoute: '申请核查路由至 application-check；额度分析路由至 limit-review；授信决策转人工审批。',
  },
  {
    id: 'npl_recovery',
    name: '不良贷款清收',
    complianceDomain: 'loan',
    protectedCoreDomains: ['借款人身份', '贷款台账', '清收处置记录'],
    objectTypes: [
      { type: '清收案件', materialized: ['caseId', 'loanRef', 'overdueDays', 'outstandingPrincipal', 'currency', 'stage'] },
      { type: '处置任务', materialized: ['taskId', 'caseId', 'actionType', 'dueAt', 'status'] },
    ],
    starterSkills: [
      { slug: 'case-triage', label: '清收案件分流', category: 'analysis' },
      { slug: 'recovery-plan', label: '拟订处置计划', category: 'planning' },
    ],
    mainAgentRoute: '案件评估路由至 case-triage；处置建议路由至 recovery-plan；对外联系及减免方案转人工复核。',
  },
  {
    id: 'ecif_dws',
    name: '统一客户信息仓库服务层',
    complianceDomain: 'general',
    protectedCoreDomains: ['统一客户标识', '源系统标识映射', '客户主档'],
    objectTypes: [
      { type: '客户标识映射', materialized: ['ecifRef', 'sourceSystem', 'sourceCustomerRef', 'matchStatus'] },
      { type: '客户汇总快照', materialized: ['ecifRef', 'asOfDate', 'activeAccountCount', 'activeLoanCount', 'qualityStatus'] },
    ],
    starterSkills: [
      { slug: 'mapping-check', label: '核查标识映射', category: 'validation' },
      { slug: 'snapshot-audit', label: '校验汇总快照', category: 'validation' },
    ],
    mainAgentRoute: '标识一致性核查路由至 mapping-check；汇总质量核查路由至 snapshot-audit；映射冲突转数据管理员复核，不自动合并主档。',
  },
]

export function applyBankTemplateToWorkspace(
  workspacePath: string,
  templateId: string,
): { template: BankDomainTemplate; generatedFiles: string[] } {
  const template = BANK_DOMAIN_TEMPLATES.find((t) => t.id === templateId)
  if (!template) {
    throw new Error(`未找到银行领域模板: ${templateId}`)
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

  for (const sk of template.starterSkills) {
    const refDir = join(workspacePath, 'skills', sk.slug, 'references')
    mkdirSync(refDir, { recursive: true })
    writeFileSync(
      join(refDir, 'ontology-binding.yaml'),
      [
        `skill: ${sk.slug}`,
        `domainId: ${domainId}`,
        `complianceDomain: ${template.complianceDomain}`,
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
      ...template.starterSkills.map((s) => `  - ${s.slug}`),
      'guardrails:',
      '  businessLanguageOnly: true',
      '  haltOnForbidden: true',
      '',
    ].join('\n'),
    'utf8',
  )
  generatedFiles.push(`agents/${template.id}-main.yaml`)

  return { template, generatedFiles }
}
