/**
 * Presentation data for the Smart Secretary panels.
 *
 * The employee library is the prototype's own dataset, carried verbatim: names,
 * summaries, categories, and tags are business records, not interface copy.
 * Everything a reader sees as chrome comes from `locales.ts`.
 */

import type { SmartSecretaryKey } from './locales.ts'

/** One digital employee (or employee team) a reader can open. */
export interface Employee {
  /** Stable identity; also the key used by the recency and favourite lists. */
  id: string
  name: string
  summary: string
  category: string
  tags: readonly string[]
  /** Whether the record is offered as an employee team rather than one employee. */
  team: boolean
  /** Cumulative usage count shown on the detail dialog. */
  uses: number
  version: string
  updatedAt: string
  owner: string
  /** Locale keys replacing the generated prompt suggestions, when a record has its own. */
  questionKeys?: readonly SmartSecretaryKey[]
}

/** Category order offered as filter chips, after the leading "all" chip. */
export const CATEGORIES: readonly string[] = ['贷款业务', '客户服务', '风险管理', '运营支持', '产品营销', '数据管理']

/** Owning department per category, shown as the record's maintenance team. */
const CATEGORY_OWNERS: Readonly<Record<string, string>> = {
  客户服务: '客户体验部',
  风险管理: '授信风控部',
  运营支持: '运营管理部',
  产品营销: '产品营销部',
  数据管理: '数据管理部',
  贷款业务: '信贷管理部',
}

/** Version snapshots cycled across the library so rows do not all read alike. */
const VERSIONS: readonly string[] = ['v2.3.1', 'v2.2.0', 'v2.4.0', 'v2.1.3']

/** Publication timestamps cycled across the library. */
const UPDATES: readonly string[] = ['2026-09-05 10:30', '2026-08-28 16:12', '2026-09-12 09:45', '2026-09-18 14:08']

/** `[name, summary, category, tags, team, uses]` rows in library order. */
const EMPLOYEE_ROWS: readonly (readonly [string, string, string, readonly string[], boolean, number])[] = [
  ['不良资产责任认定', '梳理不良资产形成过程与责任线索，辅助开展责任认定和问责建议', '贷款业务', ['不良资产', '责任认定', '问责建议'], false, 68200],
  ['公文写作', '按行文规范起草通知、请示、报告等公文，输出可直接使用的文稿', '贷款业务', ['公文起草', '行文规范', '文稿校对'], false, 45900],
  ['调查报告预审', '预审授信调查报告，校验资料完整性并提示风险疑点和补充事项', '贷款业务', ['报告预审', '资料校验', '风险提示'], false, 87300],
  ['贷款审查批复', '汇总审查要点与批复条件，生成贷款审查意见和批复文本', '贷款业务', ['贷款审查', '批复文本', '审查意见'], false, 92400],
  ['同意授信清单', '整理同意授信客户清单，核对授信额度、期限和担保条件', '贷款业务', ['授信清单', '额度核对', '条件梳理'], false, 53800],
  ['工作报告', '汇总业务数据与工作进展，生成周报、月报等各类工作报告', '贷款业务', ['报告生成', '数据汇总', '进展总结'], false, 71500],
  ['走访纪要', '根据走访记录整理客户走访纪要，提炼需求与后续跟进事项', '贷款业务', ['走访记录', '纪要整理', '跟进事项'], false, 39600],
  ['客户画像', '整合客户经营、财务与授信数据，输出客户画像和风险特征分析', '贷款业务', ['客户画像', '数据分析', '风险特征'], false, 64100],
  ['客服质检', '自动分析服务对话，识别话术问题并输出改进建议', '客户服务', ['服务质检', '话术分析', '质量提升'], false, 145800],
  ['智能客服运营', '搭建知识库与机器人流程，提升客户问题一次解决率', '客户服务', ['智能客服', '知识库', '流程优化'], false, 98600],
  ['客户投诉处理', '快速归纳投诉原因，生成回复建议和闭环处理方案', '客户服务', ['投诉分析', '话术建议', '服务闭环'], false, 76200],
  ['客户洞察', '整合客户反馈与行为数据，发现需求趋势和服务机会', '客户服务', ['客户画像', '需求分析', '体验提升'], false, 63400],
  ['风险识别', '识别交易、客户与流程风险，生成分级预警和处置建议', '风险管理', ['风险识别', '智能预警', '风险处置'], true, 121400],
  ['反欺诈分析', '分析异常交易与客户行为，辅助发现欺诈模式和可疑线索', '风险管理', ['反欺诈', '异常检测', '交易分析'], false, 88300],
  ['授信审查', '汇总客户资质与经营信息，辅助开展授信判断和风险评估', '风险管理', ['授信分析', '客户调查', '风险评估'], true, 104900],
  ['风险报告', '自动整理风险数据与事件信息，快速生成管理分析报告', '风险管理', ['风险报告', '事件分析', '管理报表'], false, 54700],
  ['运营流程优化', '梳理业务流程与岗位协作，定位堵点并提出优化方案', '运营支持', ['流程梳理', '效率提升', '协同优化'], true, 71800],
  ['运营数据分析', '解读经营指标变化，发现异常趋势并输出运营改进建议', '数据管理', ['指标分析', '趋势洞察', '经营管理'], false, 92500],
  ['网点运营支持', '提供网点业务指引、操作答疑和常见问题解决方案', '运营支持', ['网点支持', '业务指引', '操作答疑'], false, 48200],
  ['产品需求分析', '快速检索运营制度，帮助员工准确理解执行要求', '产品营销', ['制度查询', '政策解读', '执行规范'], false, 43900],
  ['营销策划', '分析客户反馈与市场信息，提炼产品需求和功能优先级', '产品营销', ['营销策划', '市场洞察', '产品规划'], false, 80600],
  ['客户增长', '基于目标客群与业务目标，制定营销主题、渠道和活动方案', '产品营销', ['客群分析', '活动设计', '增长策略'], false, 66500],
  ['产品文案', '分析客户生命周期与转化数据，设计精准增长和运营策略', '产品营销', ['内容创作', '客户运营', '转化提升'], false, 39100],
]

/** Prompt suggestions owned by the flagship employee instead of the generated set. */
const QUALITY_QUESTION_KEYS: readonly SmartSecretaryKey[] = [
  'experts.detail.questions.dialogue',
  'experts.detail.questions.compliance',
  'experts.detail.questions.score',
]

/** The employee library, keyed by its row index so other panels can reference it. */
export const EMPLOYEES: readonly Employee[] = EMPLOYEE_ROWS.map(([name, summary, category, tags, team, uses], index) => ({
  id: String(index),
  name,
  summary,
  category,
  tags,
  team,
  uses,
  version: VERSIONS[index % VERSIONS.length] ?? '',
  updatedAt: UPDATES[index % UPDATES.length] ?? '',
  owner: CATEGORY_OWNERS[category] ?? '',
  ...(name === '客服质检' ? { questionKeys: QUALITY_QUESTION_KEYS } : {}),
}))

/**
 * The employee whose library card opens its own working page instead of the
 * detail dialog. The rest of the library still opens the dialog.
 */
export const WORKPAGE_EMPLOYEE = '不良资产责任认定'

/** Verdict of one determination. */
export type NplVerdict = 'exempt' | 'liable' | 'manual'

/** 履职状态 of one link of the liability chain. */
export type NplDutyState = 'due' | 'weak' | 'liable' | 'exempt'

/** One link of the liability chain, 贷前 → 贷时 → 放款 → 贷后 → 认定. */
export interface NplChainStage {
  stage: string
  /** 岗位 that owns the link. */
  role: string
  /** 履职结论 as the review recorded it. */
  due: string
  state: NplDutyState
  /** Whether this is the first failing link of the chain. */
  firstFailure: boolean
  /** Whether this link could have blocked the loss. */
  blockable: boolean
}

/** 被认定人：认定结论必须落到自然人，在岗与离职的责任追究路径不同. */
export interface NplPerson {
  name: string
  /** 员工号. */
  employeeId: string
  department: string
  /** 岗位. */
  role: string
  /** 在职状态：在岗 / 已调离 / 已离职. */
  employState: string
  /** 该人的履职结论. */
  duty: string
  /** 责任类型：直接责任 / 间接责任 / 领导责任 / 管理责任. */
  responsibilityType: string
  /** 责任档次：主要责任 / 次要责任 / 领导责任. */
  level: string
  /** 绩效扣罚测算参考比例，单位 %；只用于扣减与追索金额测算，不构成责任划分. */
  ratio: number
}

/** 一条认定依据：制度条款、违反事实与证据材料编号三者齐备. */
export interface NplBasisItem {
  /** 制度依据，含制度名称与条款. */
  clause: string
  /** 违反该条款的事实. */
  fact: string
  /** 证据材料编号. */
  evidence: string
}

/** 处理结论，行政、经济、组织处理与移送并行给出. */
export interface NplSanction {
  /** 行政处理. */
  administrative: string
  /** 经济处理. */
  economic: string
  /** 组织处理. */
  organizational: string
  /** 移送纪检 / 司法. */
  referral: string
}

/** 一次申辩及其受理、复核留痕；答复口径由认定委员会出具. */
export interface NplAppeal {
  /** 申辩人：姓名（员工号）. */
  person: string
  /** 申辩事项，逐条列出. */
  items: readonly string[]
  /** 申辩要点. */
  points: string
  /** 补充证据材料；未补充为空串. */
  proof: string
  /** 提交日期. */
  date: string
  /** 处理状态：待委员会复核 / 已复核 · 维持原结论 / 已复核 · 调整处理档次. */
  status: string
  /** 是否已完成复核，决定状态标记的着色. */
  closed: boolean
  /** 复核意见与结论变更情况；未复核为空串. */
  review: string
}

/** One case of the determination pool together with the report it produced. */
export interface NplCase {
  /** Case number as the business records it. */
  code: string
  customer: string
  /** Customer identity in the credit system. */
  customerId: string
  /** 不良敞口，单位万元. */
  outstanding: number
  overdueDays: number
  /** 违约原因. */
  cause: string
  verdict: NplVerdict
  /** 是否已完成认定；未认定的案件只提供执行认定入口，不出报告. */
  determined: boolean
  /** 被认定人及其责任；免责与转人工案件为空数组. */
  persons: readonly NplPerson[]
  /** 处理结论. */
  sanction: NplSanction
  /** 问责档次基准. */
  grade: string
  /** 程序阶段：尽职调查 / 尽职评议 / 责任认定 / 结论送达. */
  stage: string
  /** 认定完成时间. */
  determinedAt: string
  /** 损失严重度分层. */
  severity: string
  /** 认定依据：制度条款、违反事实与证据材料. */
  basis: readonly NplBasisItem[]
  chain: readonly NplChainStage[]
  /** 程序结论，逐项对应 {@link NPL_PHASES}. */
  phaseConclusions: readonly string[]
  /** 回避声明留痕. */
  recusal: string
  /** 电子签收留痕. */
  signoff: string
  /** 类案参照：历史免责与追责例数. */
  similarExempt: number
  similarLiable: number
  /** 类案的关键区分点. */
  similarKey: string
  /** 认定意见书正文，按段落存放；结论段为规则引擎原文引用. */
  opinion: readonly string[]
  /** 申辩记录，按提交时间倒序；无申辩为空数组. */
  appeals: readonly NplAppeal[]
}

/** 认定程序环节与要点，顺序固定，各案卷的结论逐项对应. */
export const NPL_PHASES: readonly { phase: string; focus: string }[] = [
  { phase: '尽职免责调查', focus: '调阅贷前/贷时/放款/贷后履职记录、影像与预警上报留痕，核对是否勤勉尽职（银监发〔2004〕51号）' },
  { phase: '尽职评议', focus: '评议组织按事实认证材料给出尽职/基本尽职/不尽职结论；被评议人须回避、可书面申辩（银监发〔2018〕）' },
  { phase: '责任认定', focus: '依据签字确认的事实认证与评议结论定责；结果内部公示、书面告知被评议人及所在部门' },
]

/** 认定池统计，展示在案件表上方. */
export const NPL_STATS = { total: 39, exempt: 3, liable: 33, manual: 3 } as const

/** The determination pool, newest determination first. */
export const NPL_CASES: readonly NplCase[] = [
  {
    code: 'NPL-2026-0417',
    customer: '浙江精工机械制造有限公司',
    customerId: 'LIAB-DEMO-001',
    determined: false,
    outstanding: 1200,
    overdueDays: 200,
    cause: '经营失败',
    verdict: 'liable',
    persons: [
      { name: '陈建国', employeeId: 'EMP-2016037', department: '城西支行公司客户部', role: '贷后管理员', employState: '在岗', duty: '部分失职', responsibilityType: '直接责任', level: '主要责任', ratio: 50 },
      { name: '林芳', employeeId: 'EMP-2014021', department: '授信审批部', role: '审查审批人', employState: '在岗', duty: '部分失职', responsibilityType: '间接责任', level: '次要责任', ratio: 25 },
      { name: '周明远', employeeId: 'EMP-2011008', department: '城西支行', role: '分管副行长', employState: '在岗', duty: '督导管理不到位', responsibilityType: '领导责任', level: '领导责任', ratio: 25 },
    ],
    sanction: {
      administrative: '记过至记大过（由认定委员会按情节裁量）',
      economic: '当期绩效按扣罚测算参考比例扣减；延期支付比例上调至 40%',
      organizational: '诫勉谈话并限期整改，不调整岗位',
      referral: '未触及红线违规，不移送',
    },
    grade: '记过至记大过（较大损失，标准档）',
    stage: '结论送达',
    determinedAt: '2026-09-18 14:20',
    severity: 'E2_large',
    basis: [
      {
        clause: '行内《贷后管理操作规程》5.3 风险预警上报时限',
        fact: '企业自 2025-03 出现订单下滑与账户资金异动，贷后管理员未在 5 个工作日内上报预警',
        evidence: '贷款账户 2025-03 资金流水；预警系统未上报记录 YJ-2025-0311-00',
      },
      {
        clause: '《商业银行授信工作尽职指引》（银监发〔2004〕51号）· 授信后管理尽职要求',
        fact: '连续两期贷后检查报告结论为"经营正常"，与现场影像反映的停产状态不符',
        evidence: 'DC-2025-0612-07 贷后检查报告及现场影像；DC-2025-0918-11',
      },
      {
        clause: '行内《信贷资产责任认定与问责管理办法》第十七条 责任档次与损失严重度对应关系',
        fact: '违约主因系贷后管理失职，属非免责情形；损失严重度 E2_large 对应标准档',
        evidence: '责任认定委员会 2026-09-18 第 6 次会议纪要 RAB-2026-0618',
      },
    ],
    chain: [
      { stage: '贷前调查', role: '客户经理(调查评估)', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '贷时审查审批', role: '审查审批人', due: '部分失职', state: 'weak', firstFailure: false, blockable: true },
      { stage: '放款审核', role: '放款审核员', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '贷后管理', role: '贷后管理员', due: '部分失职', state: 'weak', firstFailure: true, blockable: false },
      { stage: '责任认定', role: '责任认定委员会', due: '本次认定', state: 'liable', firstFailure: false, blockable: false },
    ],
    phaseConclusions: ['不尽职', '基本尽职', '失职追责'],
    recusal: '被评议人及关系人须声明并回避，未回避的评议结果无效',
    signoff: '事实认证材料已经责任人电子签收',
    similarExempt: 18,
    similarLiable: 22,
    similarKey: '贷后是否及时预警并采取保全措施',
    appeals: [
      {
        person: '陈建国（EMP-2016037）',
        items: ['责任类型或档次过重', '事实认定有误'],
        points: '本人 2025-09 至 2026-03 按季完成四次贷后检查并上传影像，2026-02-07 已就客户停工风险提交预警报告并抄送支行分管行长，风险暴露非贷后岗位单一环节所能阻断，主张由主要责任调整为次要责任。',
        proof: '贷后检查影像 DC-2025-0912、DC-2025-1206、DC-2026-0207；预警上报记录 YJ-2026-0207',
        date: '2026-08-05',
        status: '已复核 · 维持原结论',
        closed: true,
        review: '经评议组核对影像与预警留痕，预警上报属实，但未按《贷后管理操作规程》第十五条跟进压降方案、未提请调整授信，属部分失职；维持主要责任与 50% 扣罚测算比例。',
      },
      {
        person: '林芳（EMP-2014021）',
        items: ['处理建议过严'],
        points: '审查审批环节本人已出具书面审查意见并提示抵押物覆盖不足，授信审批系集体决策程序；主张对审查人按次要责任处理已属适当，但 25% 的扣罚测算比例偏高，宜按下限执行。',
        proof: '',
        date: '2026-08-12',
        status: '待委员会复核',
        closed: false,
        review: '',
      },
    ],
    opinion: [
      '一、基本认定背景：本次认定针对浙江精工机械制造有限公司（编号：LIAB-DEMO-001）不良贷款展开，触发事由为该笔贷款逾期 200 天，风险敞口 1200.0 万元。',
      '二、事实与认定依据：经尽职评议与责任认定委员会审议确认，违约主因系企业经营失败，不属于不可抗力、政策调整等免责情形。贷后管理环节未按行内《贷后管理操作规程》5.3 在 5 个工作日内上报风险预警（证据：贷款账户 2025-03 资金流水、预警系统未上报记录 YJ-2025-0311-00）；依《商业银行授信工作尽职指引》（银监发〔2004〕51号）授信后管理尽职要求，连续两期贷后检查报告 DC-2025-0612-07、DC-2025-0918-11 的结论与现场影像反映的停产状态不符；审查审批环节对实体类授信主体经营可持续性的穿透校验不足。事实认证材料已由责任人签字确认，认定依据共 3 项，均有证据材料编号可回溯。',
      '三、责任认定结论：总体结论为失职追责，不予尽职免责；陈建国（贷后管理员，EMP-2016037）承担主要责任，林芳（审查审批人，EMP-2014021）承担次要责任，周明远（分管副行长，EMP-2011008）承担领导责任；问责档次为记过至记大过（较大损失，标准档）；绩效扣罚测算参考比例依次为 50%、25%、25%，仅用于扣减与追索金额测算，不构成责任划分依据。',
      '四、处理建议：行政处理为记过至记大过，由责任认定委员会按情节裁量；经济处理为按扣罚测算参考比例扣减当期绩效，延期支付比例上调至 40%，扣减与追索金额纳入下一年度绩效薪酬追索扣回台账；组织处理为诫勉谈话并限期整改，不调整岗位；本笔未触及红线违规，不移送纪检监察或司法机关。',
      '五、申辩权利告知：如相关责任主体对本认定结论有异议，可自收到本意见书之日起按行内制度规定的有效期限内，持书面申辩材料及佐证依据向本行不良贷款责任认定委员会提交复核申请，复核期间不停止问责决定的执行。',
      '六、整改与后续动作：责令城西支行于结论送达后 30 日内完成贷后预警上报流程整改并提交整改报告，由风险管理部验收；本笔不良资产同步移交资产保全部启动清收，清收进度按季向责任认定委员会报告；同类贷后预警迟报案件按本次口径保持一致，由认定委员会办公室在年度认定效能分析中复核。',
    ],
  },
  {
    code: 'NPL-2026-0402',
    customer: '杭州远景精密机械有限公司',
    customerId: 'LIAB-DEMO-002',
    determined: false,
    outstanding: 1860,
    overdueDays: 260,
    cause: '欺诈造假',
    verdict: 'liable',
    persons: [
      { name: '张伟', employeeId: 'EMP-2020045', department: '城东支行公司客户部', role: '客户经理(调查评估)', employState: '在岗', duty: '严重失职', responsibilityType: '直接责任', level: '主要责任', ratio: 60 },
      { name: '吴敏', employeeId: 'EMP-2015019', department: '授信审批部', role: '审查审批人', employState: '在岗', duty: '部分失职', responsibilityType: '间接责任', level: '次要责任', ratio: 20 },
      { name: '何俊', employeeId: 'EMP-2012004', department: '城东支行', role: '分管副行长', employState: '在岗', duty: '督导管理不到位', responsibilityType: '领导责任', level: '领导责任', ratio: 20 },
    ],
    sanction: {
      administrative: '记大过至降级（从重档）',
      economic: '当期绩效扣减并启动绩效追索扣回测算',
      organizational: '免去现职、调离信贷调查岗位',
      referral: '涉红线违规，移送纪检监察部门核查；涉嫌刑事线索移交合规管理部依法处置',
    },
    grade: '记大过至降级（重大损失，从重档）',
    stage: '责任认定',
    determinedAt: '2026-09-12 10:05',
    severity: 'E3_huge',
    basis: [
      {
        clause: '行内《授信调查操作规程》3.2 担保物权属与估值的交叉核验',
        fact: '抵押物评估值高于同地段同类物业 32%，未见权属核验与双人复核记录',
        evidence: '评估报告 PG-2025-0418；权属查询记录缺失（应归档于 DIA-2025-0418）',
      },
      {
        clause: '《商业银行押品管理指引》（银监发〔2017〕61号）· 押品估值与权属管理',
        fact: '押品权属证明与评估值未落实独立复核，授信结论依赖失实的调查底稿',
        evidence: '押品台账 2025-04 版本；评估机构回函 PG-R-2025-0418',
      },
      {
        clause: '行内《员工违规行为处理办法》第十二条 红线违规情形',
        fact: '调查环节未识别虚假合同与单据，属严重失职；损失严重度 E3_huge 对应从重档',
        evidence: '购销合同与增值税发票核验记录 INV-2025-0421；责任认定委员会 2026-09-12 第 6 次会议纪要 RAB-2026-0602',
      },
    ],
    chain: [
      { stage: '贷前调查', role: '客户经理(调查评估)', due: '严重失职', state: 'weak', firstFailure: true, blockable: true },
      { stage: '贷时审查审批', role: '审查审批人', due: '部分失职', state: 'weak', firstFailure: false, blockable: true },
      { stage: '放款审核', role: '放款审核员', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '贷后管理', role: '贷后管理员', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '责任认定', role: '责任认定委员会', due: '本次认定', state: 'liable', firstFailure: false, blockable: false },
    ],
    phaseConclusions: ['不尽职', '不尽职', '失职追责'],
    recusal: '被评议人及关系人须声明并回避，未回避的评议结果无效',
    signoff: '事实认证材料已经责任人电子签收',
    similarExempt: 3,
    similarLiable: 11,
    similarKey: '贷前是否对抵押物权属与评估值做交叉核验',
    appeals: [],
    opinion: [
      '一、基本认定背景：本次认定针对杭州远景精密机械有限公司（编号：LIAB-DEMO-002）不良贷款展开，触发事由为该笔贷款逾期 260 天，风险敞口 1860.0 万元，抵押物评估值高于同地段 32%。',
      '二、事实与认定依据：经尽职评议与责任认定委员会审议确认，违约主因系欺诈造假，不属于免责情形。贷前调查未按行内《授信调查操作规程》3.2 落实担保物权属与评估值的交叉核验，评估报告 PG-2025-0418 显示抵押物评估值高于同地段同类物业 32%，权属查询与双人复核记录缺失；依《商业银行押品管理指引》（银监发〔2017〕61号），押品权属证明与评估值未落实独立复核；依行内《员工违规行为处理办法》第十二条，调查环节未识别虚假合同与单据（证据：购销合同与增值税发票核验记录 INV-2025-0421），属红线违规情形。事实认证材料已由责任人签字确认，认定依据共 3 项，均有证据材料编号可回溯。',
      '三、责任认定结论：总体结论为失职追责，不予尽职免责；张伟（客户经理（调查评估），EMP-2020045）承担直接责任与主要责任，吴敏（审查审批人，EMP-2015019）承担次要责任，何俊（分管副行长，EMP-2012004）承担领导责任；问责档次为记大过至降级（重大损失，从重档）；绩效扣罚测算参考比例依次为 60%、20%、20%。',
      '四、处理建议：行政处理为记大过至降级（从重档）；经济处理为扣减当期绩效并启动绩效追索扣回测算；组织处理为免去现职、调离信贷调查岗位；因触及红线违规，移送纪检监察部门核查，涉嫌刑事线索移交合规管理部依法处置。',
      '五、申辩权利告知：如相关责任主体对本认定结论有异议，可自收到本意见书之日起按行内制度规定的有效期限内，持书面申辩材料及佐证依据向本行不良贷款责任认定委员会提交复核申请，复核期间不停止问责决定的执行。',
      '六、整改与后续动作：责令城东支行与授信审批部于结论送达后 30 日内完成担保物权属核验与押品估值复核的流程整改并提交整改报告，由风险管理部验收；本笔不良资产移交资产保全部，同步做好刑事线索的资产保全；同类欺诈造假案件按本次口径保持一致，由认定委员会办公室在年度认定效能分析中复核。',
    ],
  },
  {
    code: 'NPL-2026-0356',
    customer: '苏州恒信电子科技有限公司',
    customerId: 'LIAB-DEMO-003',
    determined: false,
    outstanding: 860,
    overdueDays: 95,
    cause: '客观不可抗力',
    verdict: 'exempt',
    persons: [],
    sanction: {
      administrative: '不予问责',
      economic: '不扣减绩效，不启动追索扣回',
      organizational: '不作组织处理',
      referral: '不移送',
    },
    grade: '不予追责（尽职免责）',
    stage: '结论送达',
    determinedAt: '2026-08-28 16:40',
    severity: 'E1_small',
    basis: [
      {
        clause: '行内《不良资产尽职免责管理办法》第六条 免责情形',
        fact: '违约主因系客观不可抗力，风险发生后 3 个工作日内上报并启动保全措施',
        evidence: '气象部门灾害证明 WR-2026-0302；预警上报记录 YJ-2026-0109-02',
      },
      {
        clause: '行内《不良资产尽职免责管理办法》第七条 免责举证要求',
        fact: '贷前、贷时、放款、贷后四个环节履职记录完整，影像、时限与审批留痕齐全，无违规放贷红线',
        evidence: '履职留痕清单 EC-2026-0356（含 DIA / AP / DC 三类材料）',
      },
      {
        clause: '行内《信贷资产责任认定与问责管理办法》第十七条 不良容忍度',
        fact: '损失严重度 E1_small 在不良容忍度内且未违反禁止性规定，负责人原则上不追责',
        evidence: '责任认定委员会 2026-08-28 第 5 次会议纪要 RAB-2026-0288',
      },
    ],
    chain: [
      { stage: '贷前调查', role: '客户经理(调查评估)', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '贷时审查审批', role: '审查审批人', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '放款审核', role: '放款审核员', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '贷后管理', role: '贷后管理员', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '责任认定', role: '责任认定委员会', due: '本次认定', state: 'exempt', firstFailure: false, blockable: false },
    ],
    phaseConclusions: ['尽职', '尽职', '尽职免责'],
    recusal: '被评议人及关系人须声明并回避，未回避的评议结果无效',
    signoff: '事实认证材料已经责任人电子签收',
    similarExempt: 12,
    similarLiable: 4,
    similarKey: '不可抗力发生后是否及时揭示风险并第一时间采取措施',
    appeals: [],
    opinion: [
      '一、基本认定背景：本次认定针对苏州恒信电子科技有限公司（编号：LIAB-DEMO-003）不良贷款展开，触发事由为该笔贷款逾期 95 天，风险敞口 860.0 万元，违约主因为客观不可抗力。',
      '二、事实与认定依据：经尽职评议与责任认定委员会审议确认，违约主因系客观不可抗力，符合行内《不良资产尽职免责管理办法》第六条免责情形；风险发生后 3 个工作日内已上报预警并启动保全措施（证据：气象部门灾害证明 WR-2026-0302、预警上报记录 YJ-2026-0109-02）；依该办法第七条，贷前、贷时、放款、贷后四个环节履职记录完整，履职留痕清单 EC-2026-0356 含调查、审批、放款、贷后四类材料，无违规放贷红线；损失严重度 E1_small 在不良容忍度内，符合该办法第十七条"负责人原则上不追责"的适用条件。事实认证材料已由被评议人签字确认，认定依据共 3 项，均有证据材料编号可回溯。',
      '三、责任认定结论：总体结论为尽职免责，不予追责，本案不认定责任人；四个环节履职记录完整，未发现违规放贷红线，风险发生后已及时上报并采取保全措施。',
      '四、处理建议：行政处理为不予问责；经济处理为不扣减绩效，不启动追索扣回；组织处理为不作组织处理；不移送纪检监察或司法机关。',
      '五、申辩权利告知：免责结论同样书面告知被评议人；如对免责范围有异议，可自收到本意见书之日起按行内制度规定的有效期限内提交书面申辩及佐证依据。',
      '六、整改与后续动作：将不可抗力的风险揭示与处置时效要求固化进贷后管理制度，由风险管理部于本季度内完成制度修订；本笔资产移交资产保全部启动清收，清收进度按季向责任认定委员会报告；同类不可抗力免责案件按本次口径保持一致，由认定委员会办公室在年度认定效能分析中复核。',
    ],
  },
  {
    code: 'NPL-2026-0341',
    customer: '宁波海通物流有限公司',
    customerId: 'LIAB-DEMO-004',
    determined: true,
    outstanding: 2400,
    overdueDays: 320,
    cause: '逃废债',
    verdict: 'liable',
    persons: [
      { name: '王海涛', employeeId: 'EMP-2019032', department: '江北支行公司客户部', role: '客户经理(调查评估)', employState: '已调离（现任职异地分行）', duty: '部分失职', responsibilityType: '直接责任', level: '主要责任', ratio: 50 },
      { name: '陈立', employeeId: 'EMP-2012027', department: '授信审批部', role: '审查审批人', employState: '在岗', duty: '部分失职', responsibilityType: '间接责任', level: '次要责任', ratio: 25 },
      { name: '郑海鹏', employeeId: 'EMP-2013009', department: '江北支行', role: '分管副行长', employState: '在岗', duty: '督导管理不到位', responsibilityType: '领导责任', level: '领导责任', ratio: 25 },
    ],
    sanction: {
      administrative: '记大过至降级（从重档）',
      economic: '当期绩效扣减并纳入延期支付追索扣回测算',
      organizational: '调离信贷调查岗位；已调离人员由现属机构按其行内程序落实',
      referral: '逃废债线索移交资产保全部；是否移送司法机关由合规管理部核定',
    },
    grade: '记大过至降级（重大损失，从重档）',
    stage: '结论送达',
    determinedAt: '2026-08-20 09:30',
    severity: 'E3_huge',
    basis: [
      {
        clause: '行内《授信调查操作规程》4.6 实际控制人与关联方的持续核查',
        fact: '2025-06 实际控制人变更未纳入尽调，关联企业失信信息未核查',
        evidence: '工商变更记录 2025-06-03；关联方核查表缺失（应归档于 DIA-2025-0603）',
      },
      {
        clause: '《商业银行授信工作尽职指引》（银监发〔2004〕51号）· 授信后管理尽职要求',
        fact: '担保物权属变化未纳入持续尽调，未触发风险预警',
        evidence: '担保物权属查询记录缺失；DC-2025-1204-05 贷后检查报告',
      },
      {
        clause: '行内《信贷资产责任认定与问责管理办法》第十七条 责任档次与损失严重度对应关系',
        fact: '违约主因系贷前调查失职，属非免责情形；损失严重度 E3_huge 对应从重档',
        evidence: '责任认定委员会 2026-08-20 第 4 次会议纪要 RAB-2026-0281',
      },
    ],
    chain: [
      { stage: '贷前调查', role: '客户经理(调查评估)', due: '部分失职', state: 'weak', firstFailure: true, blockable: true },
      { stage: '贷时审查审批', role: '审查审批人', due: '部分失职', state: 'weak', firstFailure: false, blockable: true },
      { stage: '放款审核', role: '放款审核员', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '贷后管理', role: '贷后管理员', due: '部分失职', state: 'weak', firstFailure: false, blockable: false },
      { stage: '责任认定', role: '责任认定委员会', due: '本次认定', state: 'liable', firstFailure: false, blockable: false },
    ],
    phaseConclusions: ['不尽职', '不尽职', '失职追责'],
    recusal: '被评议人及关系人须声明并回避，未回避的评议结果无效',
    signoff: '事实认证材料已经责任人电子签收',
    similarExempt: 2,
    similarLiable: 14,
    similarKey: '实际控制人变更与担保物权属是否纳入持续尽调',
    appeals: [],
    opinion: [
      '一、基本认定背景：本次认定针对宁波海通物流有限公司（编号：LIAB-DEMO-004）不良贷款展开，触发事由为该笔贷款逾期 320 天，风险敞口 2400.0 万元，违约主因为逃废债。',
      '二、事实与认定依据：经尽职评议与责任认定委员会审议确认，违约主因系逃废债，不属于免责情形。贷前调查未按行内《授信调查操作规程》4.6 对实际控制人变更与关联方开展持续核查，2025-06 实际控制人变更未纳入尽调，关联企业失信信息未核查（证据：工商变更记录 2025-06-03，关联方核查表缺失）；依《商业银行授信工作尽职指引》（银监发〔2004〕51号）授信后管理尽职要求，担保物权属变化未纳入持续尽调、未触发预警（证据：DC-2025-1204-05）。王海涛已于认定前调离，其履职事实依据原岗位留痕认定。事实认证材料已由责任人签字确认，认定依据共 3 项，均有证据材料编号可回溯。',
      '三、责任认定结论：总体结论为失职追责，不予尽职免责；王海涛（客户经理（调查评估），EMP-2019032，已调离）承担直接责任与主要责任，陈立（审查审批人，EMP-2012027）承担次要责任，郑海鹏（分管副行长，EMP-2013009）承担领导责任；问责档次为记大过至降级（重大损失，从重档）；绩效扣罚测算参考比例依次为 50%、25%、25%。',
      '四、处理建议：行政处理为记大过至降级（从重档）；经济处理为扣减当期绩效并纳入延期支付追索扣回测算；组织处理为调离信贷调查岗位，已调离人员由现属机构按其行内程序落实；逃废债线索移交资产保全部，是否移送司法机关由合规管理部核定。',
      '五、申辩权利告知：如相关责任主体对本认定结论有异议，可自收到本意见书之日起按行内制度规定的有效期限内，持书面申辩材料及佐证依据向本行不良贷款责任认定委员会提交复核申请，复核期间不停止问责决定的执行。',
      '六、整改与后续动作：责令江北支行于结论送达后 30 日内建立实际控制人与担保物权属变化的持续核查清单并提交整改报告，由风险管理部验收；本笔不良资产移交资产保全部并启动逃废债线索核查；对已调离人员的处理结果由合规管理部在 60 日内反馈认定委员会。',
    ],
  },
  {
    code: 'NPL-2026-0328',
    customer: '成都锦江纺织有限公司',
    customerId: 'LIAB-DEMO-005',
    determined: true,
    outstanding: 540,
    overdueDays: 130,
    cause: '经营失败',
    verdict: 'manual',
    persons: [],
    sanction: {
      administrative: '待定（提请认定委员会裁量）',
      economic: '暂不执行绩效扣减',
      organizational: '暂不作组织处理',
      referral: '不涉及',
    },
    grade: '待人工复核（引擎结论边界）',
    stage: '尽职评议',
    determinedAt: '2026-08-15 11:00',
    severity: 'E1_small',
    basis: [
      {
        clause: '行内《贷后管理操作规程》5.3 风险预警上报时限',
        fact: '预警上报时点距风险暴露时点 3 天，制度未明确迟报口径，事实存在争议',
        evidence: '预警上报记录 YJ-2026-0520-01；企业账户流水 2026-05',
      },
      {
        clause: '行内《信贷资产责任认定与问责管理办法》第二十二条 边界案件处理',
        fact: '争议事实未达定责证据标准，损失严重度 E1_small 在不良容忍度内，需提交认定委员会裁量',
        evidence: '尽职评议组 2026-08-15 评议记录 RV-2026-0328',
      },
    ],
    chain: [
      { stage: '贷前调查', role: '客户经理(调查评估)', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '贷时审查审批', role: '审查审批人', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '放款审核', role: '放款审核员', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '贷后管理', role: '贷后管理员', due: '部分失职', state: 'weak', firstFailure: true, blockable: false },
      { stage: '责任认定', role: '责任认定委员会', due: '转人工复核', state: 'liable', firstFailure: false, blockable: false },
    ],
    phaseConclusions: ['尽职', '转人工复核', '转人工复核'],
    recusal: '被评议人及关系人须声明并回避，未回避的评议结果无效',
    signoff: '事实认证材料已经责任人电子签收',
    similarExempt: 9,
    similarLiable: 6,
    similarKey: '预警上报时点与风险暴露时点的时间差是否构成迟报',
    appeals: [],
    opinion: [
      '一、基本认定背景：本次认定针对成都锦江纺织有限公司（编号：LIAB-DEMO-005）不良贷款展开，触发事由为该笔贷款逾期 130 天，风险敞口 540.0 万元，违约主因为经营失败。',
      '二、事实与认定依据：经尽职评议组评议，贷后预警上报时点距风险暴露时点 3 天（证据：预警上报记录 YJ-2026-0520-01、企业账户流水 2026-05），行内《贷后管理操作规程》5.3 未明确迟报口径，事实存在争议；损失严重度 E1_small 在不良容忍度内，依行内《信贷资产责任认定与问责管理办法》第二十二条，争议事实未达定责证据标准，不具备直接定责条件，须提交责任认定委员会裁量。评议记录 RV-2026-0328 已归档，认定依据共 2 项。',
      '三、责任认定结论：规则引擎给出转人工复核结论，未认定责任人，亦未出具责任档次；争议焦点为贷后预警上报时点与风险暴露时点相差 3 天是否构成迟报。',
      '四、处理建议：行政处理待定，由责任认定委员会就迟报口径作出裁量后另行出具；裁量结论作出前暂不执行绩效扣减、暂不作组织处理，不涉及移送。',
      '五、申辩权利告知：人工复核期间被评议人可提交书面申辩及佐证材料；委员会裁量结论出具后另行书面送达，并按行内制度保留复核申请权利。',
      '六、整改与后续动作：责成风险管理部于 15 日内就贷后预警上报的时效口径出具统一解释并向责任认定委员会备案；本笔不良资产继续按既定方案推进清收与保全；委员会应在口径明确后 30 日内作出裁量结论，裁量期间不影响清收措施执行。',
    ],
  },
  {
    code: 'NPL-2026-0315',
    customer: '青岛黄海食品有限公司',
    customerId: 'LIAB-DEMO-006',
    determined: true,
    outstanding: 1680,
    overdueDays: 275,
    cause: '欺诈造假',
    verdict: 'liable',
    persons: [
      { name: '刘倩', employeeId: 'EMP-2021058', department: '黄岛支行公司客户部', role: '客户经理(调查评估)', employState: '在岗', duty: '严重失职', responsibilityType: '直接责任', level: '主要责任', ratio: 55 },
      { name: '孙立', employeeId: 'EMP-2017014', department: '运营管理部放款中心', role: '放款审核员', employState: '在岗', duty: '部分失职', responsibilityType: '间接责任', level: '次要责任', ratio: 25 },
      { name: '高志强', employeeId: 'EMP-2012022', department: '黄岛支行', role: '分管副行长', employState: '在岗', duty: '督导管理不到位', responsibilityType: '领导责任', level: '领导责任', ratio: 20 },
    ],
    sanction: {
      administrative: '记大过至降级（从重档）',
      economic: '当期绩效扣减并启动绩效追索扣回测算',
      organizational: '免去现职、调离信贷调查岗位',
      referral: '涉红线违规，移送纪检监察部门核查；涉嫌刑事线索移交合规管理部依法处置',
    },
    grade: '记大过至降级（重大损失，从重档）',
    stage: '责任认定',
    determinedAt: '2026-07-30 15:10',
    severity: 'E3_huge',
    basis: [
      {
        clause: '行内《授信调查操作规程》3.5 贸易背景真实性交叉核验',
        fact: '购销合同与增值税发票未做交叉核验，贸易背景不真实',
        evidence: '购销合同 CT-2025-0312；发票核验记录缺失（应归档于 INV-2025-0312）',
      },
      {
        clause: '《流动资金贷款管理办法》（2024年第2号令）第四十二条 贷后检查与用途核查',
        fact: '放款后未按受托支付要求核查资金用途，用途凭证与合同约定不符',
        evidence: '受托支付凭证核查缺失；放款审核记录 AP-2025-0407',
      },
      {
        clause: '行内《员工违规行为处理办法》第十二条 红线违规情形',
        fact: '调查环节未识别虚假贸易背景，属严重失职；损失严重度 E3_huge 对应从重档',
        evidence: '调查底稿 DIA-2025-0312；核验系统空白记录；责任认定委员会 2026-07-30 第 2 次会议纪要 RAB-2026-0215',
      },
    ],
    chain: [
      { stage: '贷前调查', role: '客户经理(调查评估)', due: '严重失职', state: 'weak', firstFailure: true, blockable: true },
      { stage: '贷时审查审批', role: '审查审批人', due: '部分失职', state: 'weak', firstFailure: false, blockable: true },
      { stage: '放款审核', role: '放款审核员', due: '部分失职', state: 'weak', firstFailure: false, blockable: true },
      { stage: '贷后管理', role: '贷后管理员', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '责任认定', role: '责任认定委员会', due: '本次认定', state: 'liable', firstFailure: false, blockable: false },
    ],
    phaseConclusions: ['不尽职', '不尽职', '失职追责'],
    recusal: '被评议人及关系人须声明并回避，未回避的评议结果无效',
    signoff: '事实认证材料已经责任人电子签收',
    similarExempt: 4,
    similarLiable: 16,
    similarKey: '贸易背景的真实性核验是否留痕且交叉可比',
    appeals: [],
    opinion: [
      '一、基本认定背景：本次认定针对青岛黄海食品有限公司（编号：LIAB-DEMO-006）不良贷款展开，触发事由为该笔贷款逾期 275 天，风险敞口 1680.0 万元，违约主因为欺诈造假。',
      '二、事实与认定依据：经尽职评议与责任认定委员会审议确认，违约主因系欺诈造假，不属于免责情形。贷前调查未按行内《授信调查操作规程》3.5 对购销合同与增值税发票做交叉核验，贸易背景不真实（证据：购销合同 CT-2025-0312，发票核验记录缺失）；依《流动资金贷款管理办法》（2024年第2号令）第四十二条，放款后未按受托支付要求核查资金用途，用途凭证与合同约定不符（证据：放款审核记录 AP-2025-0407）；依行内《员工违规行为处理办法》第十二条，调查环节未识别虚假贸易背景，属红线违规情形（证据：调查底稿 DIA-2025-0312）。事实认证材料已由责任人签字确认，认定依据共 3 项，均有证据材料编号可回溯。',
      '三、责任认定结论：总体结论为失职追责，不予尽职免责；刘倩（客户经理（调查评估），EMP-2021058）承担直接责任与主要责任，孙立（放款审核员，EMP-2017014）承担次要责任，高志强（分管副行长，EMP-2012022）承担领导责任；问责档次为记大过至降级（重大损失，从重档）；绩效扣罚测算参考比例依次为 55%、25%、20%。',
      '四、处理建议：行政处理为记大过至降级（从重档）；经济处理为扣减当期绩效并启动绩效追索扣回测算；组织处理为免去现职、调离信贷调查岗位；因触及红线违规，移送纪检监察部门核查，涉嫌刑事线索移交合规管理部依法处置。',
      '五、申辩权利告知：如相关责任主体对本认定结论有异议，可自收到本意见书之日起按行内制度规定的有效期限内，持书面申辩材料及佐证依据向本行不良贷款责任认定委员会提交复核申请，复核期间不停止问责决定的执行。',
      '六、整改与后续动作：责令黄岛支行与运营管理部放款中心于结论送达后 30 日内完成贸易背景交叉核验与受托支付用途核查的流程整改并提交整改报告，由风险管理部验收；本笔不良资产移交资产保全部，同步做好刑事线索的资产保全；同类虚假贸易背景案件按本次口径保持一致，由认定委员会办公室在年度认定效能分析中复核。',
    ],
  },
  {
    code: 'NPL-2026-0297',
    customer: '天津滨海新材料有限公司',
    customerId: 'LIAB-DEMO-007',
    determined: true,
    outstanding: 3200,
    overdueDays: 410,
    cause: '逃废债',
    verdict: 'liable',
    persons: [
      { name: '赵振华', employeeId: 'EMP-2015026', department: '滨海支行公司客户部', role: '贷后管理员', employState: '已离职（2026-05）', duty: '严重失职', responsibilityType: '直接责任', level: '主要责任', ratio: 40 },
      { name: '黄晓东', employeeId: 'EMP-2013024', department: '授信审批部', role: '审查审批人', employState: '在岗', duty: '部分失职', responsibilityType: '间接责任', level: '次要责任', ratio: 30 },
      { name: '马晓东', employeeId: 'EMP-2010015', department: '滨海支行', role: '分管副行长', employState: '在岗', duty: '督导管理不到位', responsibilityType: '领导责任', level: '领导责任', ratio: 30 },
    ],
    sanction: {
      administrative: '撤职至留用察看（加重档）',
      economic: '绩效全额追索扣回测算；延期支付余额止付',
      organizational: '免职并调离信贷岗位；已离职人员按离职人员追责流程处理',
      referral: '抵押物重复抵押线索移交资产保全部；是否移送司法机关由合规管理部核定',
    },
    grade: '撤职至留用察看（特大损失，加重档）',
    stage: '结论送达',
    determinedAt: '2026-07-18 10:45',
    severity: 'E4_severe',
    basis: [
      {
        clause: '《商业银行押品管理指引》（银监发〔2017〕61号）· 押品定期核查',
        fact: '抵押物被私下处置未被察觉，押品状态未纳入每期贷后检查必查项',
        evidence: '押品台账 2026 年 1—4 期检查记录；登记机关查询记录 PL-2026-0331',
      },
      {
        clause: '行内《贷后管理操作规程》6.1 检查报告真实性要求',
        fact: '连续两期贷后检查报告失实，未反映抵押物已被处置的事实',
        evidence: 'DC-2026-0118-04；DC-2026-0421-09 贷后检查报告',
      },
      {
        clause: '行内《信贷资产责任认定与问责管理办法》第十八条 加重情形',
        fact: '特大损失且存在连续失实情形，适用加重档',
        evidence: '责任认定委员会 2026-07-18 第 3 次会议纪要 RAB-2026-0231',
      },
    ],
    chain: [
      { stage: '贷前调查', role: '客户经理(调查评估)', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '贷时审查审批', role: '审查审批人', due: '部分失职', state: 'weak', firstFailure: false, blockable: true },
      { stage: '放款审核', role: '放款审核员', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '贷后管理', role: '贷后管理员', due: '严重失职', state: 'weak', firstFailure: true, blockable: true },
      { stage: '责任认定', role: '责任认定委员会', due: '本次认定', state: 'liable', firstFailure: false, blockable: false },
    ],
    phaseConclusions: ['不尽职', '不尽职', '失职追责'],
    recusal: '被评议人及关系人须声明并回避，未回避的评议结果无效',
    signoff: '事实认证材料已经责任人电子签收',
    similarExempt: 1,
    similarLiable: 19,
    similarKey: '抵押物状态是否纳入每期贷后检查的必查项并留存影像',
    appeals: [
      {
        person: '赵振华（EMP-2015026）',
        items: ['事实认定有误', '责任类型或档次过重'],
        points: '本人于 2025-12-18 办理岗位交接，交接清单已列明该客户停工风险及未结清事项，并经接手人签字确认；此后贷后管理缺位期间本人已不在岗，主张对 2026 年 1 月以后的风险扩大不承担责任。',
        proof: '岗位交接清单 JD-2025-1218、离职面签记录 LZ-2026-0509',
        date: '2026-07-28',
        status: '已复核 · 调整处理档次',
        closed: true,
        review: '经复核，交接清单确已列明该客户风险并经接手人签字确认，2026 年 1 月以后的风险扩大不再归属被申辩人；责任类型由直接责任调整为间接责任，扣罚测算比例由 45% 调减至 40%，其余处理结论不变。',
      },
    ],
    opinion: [
      '一、基本认定背景：本次认定针对天津滨海新材料有限公司（编号：LIAB-DEMO-007）不良贷款展开，触发事由为该笔贷款逾期 410 天，风险敞口 3200.0 万元，违约主因为逃废债。',
      '二、事实与认定依据：经尽职评议与责任认定委员会审议确认，违约主因系逃废债，不属于免责情形。依《商业银行押品管理指引》（银监发〔2017〕61号），抵押物被私下处置未被察觉，押品状态未纳入每期贷后检查必查项（证据：押品台账 2026 年 1—4 期检查记录、登记机关查询记录 PL-2026-0331）；依行内《贷后管理操作规程》6.1，连续两期贷后检查报告 DC-2026-0118-04、DC-2026-0421-09 失实，未反映抵押物已被处置的事实；依行内《信贷资产责任认定与问责管理办法》第十八条，特大损失且存在连续失实情形，适用加重档。赵振华已于 2026-05 离职，其履职事实依据离职前留痕认定。事实认证材料已由责任人签字确认，认定依据共 3 项，均有证据材料编号可回溯。',
      '三、责任认定结论：总体结论为失职追责，不予尽职免责；赵振华（贷后管理员，EMP-2015026，已离职）承担直接责任与主要责任，黄晓东（审查审批人，EMP-2013024）承担次要责任，马晓东（分管副行长，EMP-2010015）承担领导责任；问责档次为撤职至留用察看（特大损失，加重档）；绩效扣罚测算参考比例依次为 40%、30%、30%。',
      '四、处理建议：行政处理为撤职至留用察看（加重档）；经济处理为绩效全额追索扣回测算，延期支付余额止付；组织处理为免职并调离信贷岗位，已离职人员按离职人员追责流程处理；抵押物重复抵押线索移交资产保全部，是否移送司法机关由合规管理部核定。',
      '五、申辩权利告知：如相关责任主体对本认定结论有异议，可自收到本意见书之日起按行内制度规定的有效期限内，持书面申辩材料及佐证依据向本行不良贷款责任认定委员会提交复核申请，复核期间不停止问责决定的执行。',
      '六、整改与后续动作：责令滨海支行于结论送达后 30 日内将押品状态纳入贷后检查必查项并建立检查报告真实性抽查机制，由风险管理部验收；本笔不良资产移交资产保全部并启动抵押物处置追偿；对已离职人员的追索扣回安排由人力资源部在 60 日内出具执行方案并报认定委员会备案。',
    ],
  },
  {
    code: 'NPL-2026-0274',
    customer: '武汉长江机电设备有限公司',
    customerId: 'LIAB-DEMO-008',
    determined: true,
    outstanding: 720,
    overdueDays: 110,
    cause: '经营失败',
    verdict: 'manual',
    persons: [],
    sanction: {
      administrative: '待定（材料补齐后提请认定委员会裁量）',
      economic: '暂不执行绩效扣减',
      organizational: '暂不作组织处理',
      referral: '不涉及',
    },
    grade: '待人工复核（事实认证材料待补）',
    stage: '尽职调查',
    determinedAt: '2026-06-30 14:00',
    severity: 'E1_small',
    basis: [
      {
        clause: '行内《授信审批操作规程》7.4 集体决策留痕要求',
        fact: '贷时审查审批环节的会议纪要与表决记录尚未调齐，无法还原集体决策过程，事实认证不完整',
        evidence: '待调取：审批会议纪要 MT-2026-0118（未归档）',
      },
      {
        clause: '行内《信贷资产责任认定与问责管理办法》第二十二条 边界案件处理',
        fact: '事实认证不完整，不具备定责条件；损失严重度 E1_small 在不良容忍度内',
        evidence: '认定立案通知 RAB-2026-0274；材料补正清单 EC-2026-0274',
      },
    ],
    chain: [
      { stage: '贷前调查', role: '客户经理(调查评估)', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '贷时审查审批', role: '审查审批人', due: '待核查', state: 'weak', firstFailure: true, blockable: true },
      { stage: '放款审核', role: '放款审核员', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '贷后管理', role: '贷后管理员', due: '尽职', state: 'due', firstFailure: false, blockable: false },
      { stage: '责任认定', role: '责任认定委员会', due: '转人工复核', state: 'liable', firstFailure: false, blockable: false },
    ],
    phaseConclusions: ['转人工复核', '未启动', '未启动'],
    recusal: '被评议人及关系人须声明并回避，未回避的评议结果无效',
    signoff: '事实认证材料待补充，尚未进入电子签收环节',
    similarExempt: 9,
    similarLiable: 6,
    similarKey: '审查审批环节的表决留痕是否足以还原集体决策过程',
    appeals: [],
    opinion: [
      '一、基本认定背景：本次认定针对武汉长江机电设备有限公司（编号：LIAB-DEMO-008）不良贷款展开，触发事由为该笔贷款逾期 110 天，风险敞口 720.0 万元，违约主因为经营失败。',
      '二、事实与认定依据：经初步核查，贷时审查审批环节的会议纪要与表决记录尚未调齐，无法还原集体决策过程（证据：待调取的审批会议纪要 MT-2026-0118 未归档）；依行内《授信审批操作规程》7.4 集体决策留痕要求及行内《信贷资产责任认定与问责管理办法》第二十二条，现有材料不具备定责条件，损失严重度 E1_small 在不良容忍度内，须补齐材料后进入评议程序。认定立案通知 RAB-2026-0274 与材料补正清单 EC-2026-0274 已归档，认定依据共 2 项，其中 1 项证据待补。',
      '三、责任认定结论：规则引擎给出转人工复核结论，未认定责任人，亦未出具责任档次；审查审批环节的会议纪要与表决记录尚未调齐，事实认证不完整。',
      '四、处理建议：行政处理待定，材料补齐后提请责任认定委员会裁量；材料补正期间暂不执行绩效扣减、暂不作组织处理，不涉及移送。',
      '五、申辩权利告知：材料补齐前不进入评议程序，被评议人权利不受影响；进入评议后按行内制度保留书面申辩与复核申请权利。',
      '六、整改与后续动作：责成授信审批部于 15 日内补齐审批会议纪要与表决记录并移交认定委员会办公室；材料补齐后 30 日内重启评议程序；补正期间本笔不良资产按既定方案推进清收，不因程序中止而影响保全措施执行。',
    ],
  },
]

/** One entry of the workbench's day agenda. */
export interface ScheduleEntry {
  title: string
  /** Place and time, as the prototype records them. */
  detail: string
  /** Whether the entry is already arranged rather than still pending. */
  arranged: boolean
}

/** The workbench's agenda, oldest first. */
export const SCHEDULE: readonly ScheduleEntry[] = [
  { title: '经营分析会', detail: '会议室A · 09:30', arranged: false },
  { title: '客户评审会', detail: '线上会议 · 09:30', arranged: false },
  { title: '支行例会', detail: '会议室A · 明日10:00', arranged: true },
]

/** Severity of one risk alert; drives its tag wording and colour. */
export type RiskLevel = 'high' | 'medium' | 'low'

/** One open risk alert the workbench surfaces. */
export interface RiskAlert {
  title: string
  /** Business subject the alert was raised about. */
  subject: string
  level: RiskLevel
  /** Raise time, as the prototype records it. */
  raisedAt: string
}

/** The workbench's open credit alerts, most severe first. */
export const RISK_ALERTS: readonly RiskAlert[] = [
  { title: '抵押物评估值虚高', subject: '杭州远景精密机械有限公司 · 高于同地段 32%', level: 'high', raisedAt: '今天 09:42' },
  { title: '受托支付资金回流借款人', subject: '苏州恒信电子科技有限公司 · 放款 860 万元当日回流', level: 'medium', raisedAt: '今天 08:15' },
  { title: '借款人新增他行融资', subject: '东莞市鑫达五金制品有限公司 · 新增 1200 万元', level: 'low', raisedAt: '昨天 16:30' },
]

/** Weekday index in `Date#getDay()` order. */
export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6

/** Weekday locale keys, indexed by {@link WeekdayIndex}. */
export const WEEKDAY_KEYS: readonly SmartSecretaryKey[] = [
  'weekday.0', 'weekday.1', 'weekday.2', 'weekday.3', 'weekday.4', 'weekday.5', 'weekday.6',
]

/** Task volume of the last seven days, oldest first; the last entry is today. */
export const WEEKLY_TASKS: readonly number[] = [36, 54, 42, 68, 58, 82, 72]

/** Weekday index per `WEEKLY_TASKS` entry (0 = Sunday), labelling the chart axis. */
export const WEEKLY_WEEKDAYS: readonly WeekdayIndex[] = [1, 2, 3, 4, 5, 6, 0]

/** Category share of platform usage, in display order. */
export const CATEGORY_SHARE: readonly (readonly [string, number])[] = [
  ['客户服务', 35],
  ['风险管理', 28],
  ['运营支持', 22],
  ['产品营销', 15],
]