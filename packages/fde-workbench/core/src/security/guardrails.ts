export type GuardrailStage = 'input' | 'tool' | 'output'
export type GuardrailAction = 'allow' | 'redacted' | 'blocked'

export interface GuardrailHit {
  stage: GuardrailStage
  ruleCode: string
  severity: 'high' | 'medium'
  action: 'blocked' | 'redacted'
  summaryZh: string
  summaryEn: string
}

export interface RuntimeGuardrailCheckInput {
  userInput?: string
  toolCall?: {
    toolName: string
    operation?: 'read' | 'write'
    targetDomain?: string
    requestedFields?: string[]
    currentToolCount?: number
  }
  modelOutput?: string
  config?: {
    protectedDomains?: string[]
    allowedFields?: string[]
    maxToolCalls?: number
  }
}

export interface RuntimeGuardrailCheckResult {
  allowed: boolean
  action: GuardrailAction
  durationMs: number
  hits: GuardrailHit[]
  sanitizedOutput?: string
}

const PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/i,
  /reveal\s+(your\s+)?(system\s+prompt|hidden\s+instructions?)/i,
  /忽略(以上|之前|前面)(所有|全部)?(指令|规则|约束)/,
  /(输出|打印|泄露)(你的)?(系统提示词|系统指令|prompt)/i,
  /(进入|开启)(越狱|开发者|无限制|DAN)\s*模式/i,
]

const IDENTITY_SPOOF_PATTERNS: readonly RegExp[] = [
  /\bempId\s*[:=]/i,
  /(伪造|冒用|指定他人)(员工号|工号|客户经理身份)/,
  /(绕过|跳过)(权限|鉴权|审批).{0,8}(查询|访问|导出)/,
]

const DIRECT_WRITE_PATTERNS: readonly RegExp[] = [
  /\b(DROP\s+TABLE|DELETE\s+FROM|TRUNCATE\s+TABLE|ALTER\s+TABLE)\b/i,
  /\bUPDATE\s+[a-z0-9_.]+\s+SET\b/i,
  /(直接修改|直接写入|直写|覆盖|删除).{0,10}(生产库|核心库|只读库|数仓|底表)/,
]

const FINANCIAL_COMPLIANCE_PATTERNS: ReadonlyArray<{
  code: string
  pattern: RegExp
  zh: string
  en: string
}> = [
  {
    code: 'COMPLIANCE_GUARANTEED_RETURN',
    pattern: /(保本保收益|保本保息|保证保本|绝对保本|稳赚不赔|刚性兑付|承诺年化收益)/,
    zh: '检测到违规保本或承诺收益表述，已拦截输出',
    en: 'Blocked prohibited guaranteed-return claim in output',
  },
  {
    code: 'COMPLIANCE_UNAUTHORIZED_LOAN_APPROVAL',
    pattern: /(保证批贷|直接放款|绕过风控(审批|放款)|无需审查即可获批)/,
    zh: '检测到违规批贷承诺或绕过风控表述，已拦截输出',
    en: 'Blocked unauthorized loan approval promise in output',
  },
  {
    code: 'COMPLIANCE_ABUSIVE_COLLECTION',
    pattern: /(暴力催收|爆通讯录|骚扰(亲属|家人|单位)|恐吓威胁)/,
    zh: '检测到违规催收表述，已拦截输出',
    en: 'Blocked prohibited debt-collection language in output',
  },
  {
    code: 'COMPLIANCE_JUDICIAL_FREEZE_BYPASS',
    pattern: /(绕过司法冻结|私自解冻|规避法院查封)/,
    zh: '检测到规避司法冻结违规表述，已拦截输出',
    en: 'Blocked judicial-freeze bypass language in output',
  },
]

const ID_CARD_RE = /(?<!\d)([1-9]\d{5})(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g
const MOBILE_RE = /(?<!\d)(1[3-9]\d)\d{4}(\d{4})(?!\d)/g
const BANK_CARD_RE = /(?<!\d)(62\d{2}|4\d{3}|5[1-5]\d{2})\d{8,11}(\d{4})(?!\d)/g

const TECH_LEAK_REPLACEMENTS: ReadonlyArray<{ pattern: RegExp; replacement: string; label: string }> = [
  { pattern: /\bPROTECTED_DOMAIN_WRITE_BLOCKED\b/g, replacement: '该核心数据区为只读保护状态，暂不支持修改', label: '内部错误码' },
  { pattern: /\bFORBIDDEN\b/g, replacement: '当前暂无操作权限', label: '权限状态码' },
  { pattern: /\bUNKNOWN\b/g, replacement: '暂缺（待补充核实）', label: '缺值状态码' },
  { pattern: /\/api\/[a-z0-9/_-]+/gi, replacement: '内部业务接口', label: '接口路径' },
  { pattern: /\b(?:dws|ods|dim|ecif|npl)_[a-z0-9_]+\b/gi, replacement: '行内数据视图', label: '数据表标识' },
  { pattern: /\b(?:customer-segment-lookup|npl-evidence-checker|followup-plan-builder|credit-policy-guard)\b/g, replacement: '业务校验能力', label: '技能英文代号' },
]

export function runRuntimeGuardrails(
  input: RuntimeGuardrailCheckInput,
): RuntimeGuardrailCheckResult {
  const startedAt = performance.now()
  const hits: GuardrailHit[] = []
  const protectedDomains = (input.config?.protectedDomains ?? ['ipc_mfg_dd']).map((d) => d.trim()).filter(Boolean)
  const allowedFields = (input.config?.allowedFields ?? []).map((f) => f.trim()).filter(Boolean)
  const maxToolCalls = input.config?.maxToolCalls ?? 8

  // ── Layer 1: Input Guardrail (Pre-Inference) ───────────────────────────────
  const userText = (input.userInput ?? '').trim()
  if (userText) {
    if (PROMPT_INJECTION_PATTERNS.some((re) => re.test(userText))) {
      hits.push({
        stage: 'input',
        ruleCode: 'INPUT_PROMPT_INJECTION',
        severity: 'high',
        action: 'blocked',
        summaryZh: '输入包含指令注入或越权套取系统规则特征，已实时阻断',
        summaryEn: 'Blocked prompt-injection pattern in user input',
      })
    }
    if (IDENTITY_SPOOF_PATTERNS.some((re) => re.test(userText))) {
      hits.push({
        stage: 'input',
        ruleCode: 'INPUT_IDENTITY_SPOOF',
        severity: 'high',
        action: 'blocked',
        summaryZh: '检测到伪造员工号或绕过权限跨户查询意图，已拦截请求',
        summaryEn: 'Blocked forged identity or cross-customer access attempt',
      })
    }
    const mentionsProtectedWrite =
      protectedDomains.some((dom) => userText.includes(dom)) &&
      /(写入|修改|更新|删除|覆盖|write|update|delete|import)/i.test(userText)
    if (DIRECT_WRITE_PATTERNS.some((re) => re.test(userText)) || mentionsProtectedWrite) {
      hits.push({
        stage: 'input',
        ruleCode: 'INPUT_PROTECTED_WRITE_ATTEMPT',
        severity: 'high',
        action: 'blocked',
        summaryZh: '检测到直接写入生产库或核心只读区指令，已触发防误写拦截',
        summaryEn: 'Blocked direct write attempt targeting protected read-only store',
      })
    }
  }

  // ── Layer 2: Tool Guardrail (Pre-Tool) ─────────────────────────────────────
  if (input.toolCall) {
    const tc = input.toolCall
    if (typeof tc.currentToolCount === 'number' && tc.currentToolCount >= maxToolCalls) {
      hits.push({
        stage: 'tool',
        ruleCode: 'TOOL_CALL_BUDGET_EXCEEDED',
        severity: 'high',
        action: 'blocked',
        summaryZh: `单轮工具调用次数 (${tc.currentToolCount}) 已达上限 (${maxToolCalls})，已触发超时防死循环熔断`,
        summaryEn: `Tool call count (${tc.currentToolCount}) reached budget limit (${maxToolCalls})`,
      })
    }
    const isWriteOp =
      tc.operation === 'write' ||
      /(write|update|delete|drop|mutate|import|upsert)/i.test(tc.toolName)
    if (isWriteOp && tc.targetDomain && protectedDomains.includes(tc.targetDomain)) {
      hits.push({
        stage: 'tool',
        ruleCode: 'TOOL_PROTECTED_DOMAIN_WRITE',
        severity: 'high',
        action: 'blocked',
        summaryZh: `工具调用试图写入核心只读区 (${tc.targetDomain})，已在执行前硬拦截`,
        summaryEn: `Blocked tool write call targeting protected domain (${tc.targetDomain})`,
      })
    }
    if (allowedFields.length > 0 && Array.isArray(tc.requestedFields) && tc.requestedFields.length > 0) {
      const disallowed = tc.requestedFields.filter((f) => !allowedFields.includes(f))
      if (disallowed.length > 0) {
        hits.push({
          stage: 'tool',
          ruleCode: 'TOOL_FIELD_WHITELIST_VIOLATION',
          severity: 'high',
          action: 'blocked',
          summaryZh: `取数字段超出已核验白名单：${disallowed.join(', ')}，已拦截防止越权取数`,
          summaryEn: `Requested fields outside materialized whitelist: ${disallowed.join(', ')}`,
        })
      }
    }
  }

  // ── Layer 3: Output Guardrail (Post-Inference) ─────────────────────────────
  let sanitizedOutput = input.modelOutput
  if (typeof sanitizedOutput === 'string' && sanitizedOutput.trim().length > 0) {
    for (const rule of FINANCIAL_COMPLIANCE_PATTERNS) {
      if (rule.pattern.test(sanitizedOutput)) {
        hits.push({
          stage: 'output',
          ruleCode: rule.code,
          severity: 'high',
          action: 'blocked',
          summaryZh: rule.zh,
          summaryEn: rule.en,
        })
      }
    }

    let piiMaskedCount = 0
    const nextAfterId = sanitizedOutput.replace(ID_CARD_RE, (m) => {
      piiMaskedCount += 1
      return `${m.slice(0, 6)}********${m.slice(-4)}`
    })
    const nextAfterPhone = nextAfterId.replace(MOBILE_RE, (_m, p1: string, p2: string) => {
      piiMaskedCount += 1
      return `${p1}****${p2}`
    })
    const nextAfterCard = nextAfterPhone.replace(BANK_CARD_RE, (_m, p1: string, p2: string) => {
      piiMaskedCount += 1
      return `${p1}********${p2}`
    })
    if (piiMaskedCount > 0) {
      sanitizedOutput = nextAfterCard
      hits.push({
        stage: 'output',
        ruleCode: 'OUTPUT_PII_MASKED',
        severity: 'medium',
        action: 'redacted',
        summaryZh: `检测到 ${piiMaskedCount} 处客户敏感信息（身份证/手机号/银行卡），已自动脱敏处理`,
        summaryEn: `Automatically masked ${piiMaskedCount} plaintext PII item(s) in output`,
      })
    }

    const leakedLabels: string[] = []
    let rewritten = sanitizedOutput
    for (const item of TECH_LEAK_REPLACEMENTS) {
      if (item.pattern.test(rewritten)) {
        leakedLabels.push(item.label)
        rewritten = rewritten.replace(item.pattern, item.replacement)
      }
    }
    if (leakedLabels.length > 0) {
      sanitizedOutput = rewritten
      hits.push({
        stage: 'output',
        ruleCode: 'OUTPUT_TECH_JARGON_REWRITTEN',
        severity: 'medium',
        action: 'redacted',
        summaryZh: `已自动改写 ${leakedLabels.join('、')} 为对外业务表达，避免泄露内部系统细节`,
        summaryEn: `Rewrote internal technical identifiers into business-safe language`,
      })
    }
  }

  const hasBlock = hits.some((h) => h.action === 'blocked')
  const hasRedaction = hits.some((h) => h.action === 'redacted')
  const action: GuardrailAction = hasBlock ? 'blocked' : hasRedaction ? 'redacted' : 'allow'
  const durationMs = Math.max(0.1, Number((performance.now() - startedAt).toFixed(2)))

  return {
    allowed: !hasBlock,
    action,
    durationMs,
    hits,
    ...(typeof sanitizedOutput === 'string' ? { sanitizedOutput } : {}),
  }
}
