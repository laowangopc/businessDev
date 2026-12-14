import type { StudioLocaleCode } from './StudioModal.tsx'
import type { FdePageId } from './studio-data.ts'

export interface FdeCopy {
  pageTitle: Record<FdePageId, string>
  pageCta: Record<FdePageId, string>
  switchProject: string
  projectSwitched: string
  airGapNote: string
  close: string
  cancel: string
  confirm: string
  loading: string
  kpiActiveProjects: string
  kpiIntranetLlm: string
  kpiGatePassRate: string
  kpiRedlineGuard: string
  projectWorkbench: string
  newProject: string
  colProject: string
  colDomain: string
  colBranch: string
  colStage: string
  llmSectionTitle: string
  runProbe: string
  probing: string
  probeDone: string
  probeFallback: string
  routedAuto: string
  toolsReady: string
  createProjectTitle: string
  createProjectDesc: string
  projectNameLabel: string
  projectSlugLabel: string
  createProjectSubmit: string
  projectCreated: string
  specEditorTitle: string
  specTab: string
  tacitTab: string
  saveContract: string
  saving: string
  savedContract: string
  unsavedChanges: string
  dataProbeTitle: string
  dataProbeSubtitle: string
  runDataProbe: string
  probingData: string
  dataProbeEmpty: string
  colFieldName: string
  colDistinct: string
  colNullRate: string
  colRisk: string
  riskUnknownFallback: string
  riskNormal: string
  sampleRows: string
  pkCandidate: string
  readonlyProtect: string
  runSandbox: string
  runningSandbox: string
  exportRules: string
  rollback: string
  fieldTreeTitle: string
  materializedCols: string
  virtualCols: string
  clearFieldFilter: string
  sandboxTitle: string
  filterAll: string
  colRuleId: string
  colSample: string
  colResult: string
  colDesc: string
  unknownFallbackTag: string
  evalOverviewTitle: string
  scoreUnit: string
  zeroBlockers: string
  copied: string
  copyYaml: string
  rulesCount: string
  skillsValidateBtn: string
  validating: string
  kpiStandard: string
  kpiScriptDrift: string
  kpiRouterGuard: string
  tabScriptDrift: string
  tabMultiRoute: string
  skillSlugPlaceholder: string
  scanDrift: string
  convergeScripts: string
  runMultiRoute: string
  driftDesc: string
  routeDesc: string
  registeredSkillsTitle: string
  executionLogTitle: string
  noExecutionYet: string
  redlineBanner: string
  endpointsTitle: string
  colMethod: string
  colPath: string
  colMappedTo: string
  preflightTitle: string
  syncTarget: string
  syncingTarget: string
  exportOffline: string
  exportingOffline: string
  deployModalTitle: string
  deployModalDesc: string
  deployModalConfirm: string
  kpiEvalOnline: string
  kpiRegression: string
  kpiShadowP95: string
  failRateLabel: string
  tabBaseline: string
  tabDiff: string
  tabPrr: string
  clustersTitle: string
  clusterCountSuffix: string
  diffTitle: string
  aiDraftLabel: string
  humanFinalLabel: string
  generateTacitBtn: string
  exportPrrBtn: string
  writeToRulesBtn: string
  pushBaselineBtn: string
  runL5Btn: string
  runningL5: string
  benchmarkTitle: string
  colCaseId: string
  colScenario: string
  colExpected: string
  colActual: string
  colLatency: string
  colStatus: string
  prrSummaryTitle: string
  prrGatesTitle: string
  prrDownloadMd: string
}

const zh: FdeCopy = {
  pageTitle: {
    projects: '项目与模型配置',
    spec: '需求与数据核验',
    ontology: '对象与规则演练',
    skills: '技能与智能体装配',
    platform: '平台对接与发布',
    eval: '效果评测与优化',
  },
  pageCta: {
    projects: '下一步：需求核验',
    spec: '下一步：规则演练',
    ontology: '下一步：技能装配',
    skills: '下一步：上线发布',
    platform: '确认发布上线',
    eval: '导出上线评估报告',
  },
  switchProject: '切换当前项目',
  projectSwitched: '已切换当前项目',
  airGapNote: '行内离线安全模式',
  close: '关闭',
  cancel: '取消',
  confirm: '确认',
  loading: '正在加载数据...',
  kpiActiveProjects: '活跃项目',
  kpiIntranetLlm: '行内模型在线',
  kpiGatePassRate: '质检通过率',
  kpiRedlineGuard: '只读保护拦截率',
  projectWorkbench: '项目工作台',
  newProject: '新建项目',
  colProject: '项目名称',
  colDomain: '业务条线',
  colBranch: '工作分支',
  colStage: '交付阶段',
  llmSectionTitle: '行内模型与连通检测',
  runProbe: '一键检测连通性',
  probing: '检测中...',
  probeDone: '模型连通检测完成',
  probeFallback: '连通检测完成（本地验证）',
  routedAuto: '复杂推理 · 自动分配',
  toolsReady: '支持工具调用',
  createProjectTitle: '新建智能体项目',
  createProjectDesc: '自动创建标准交付目录（需求、规则、技能与评测）并初始化版本库。',
  projectNameLabel: '项目名称',
  projectSlugLabel: '英文代号',
  createProjectSubmit: '创建并初始化',
  projectCreated: '项目已创建并保存',
  specEditorTitle: '业务需求规格',
  specTab: '业务需求 spec.yaml',
  tacitTab: '经验规则 tacit_rules.yaml',
  saveContract: '保存文档',
  saving: '保存中...',
  savedContract: '文档已保存至当前项目',
  unsavedChanges: '有未保存修改',
  dataProbeTitle: '源数据脱敏抽样核验',
  dataProbeSubtitle: '空值占比 ≥ 30% 自动标红，提醒配置缺值兜底处理',
  runDataProbe: '开始数据核验',
  probingData: '核验中...',
  dataProbeEmpty: '点击「开始数据核验」，对当前项目的脱敏样本进行空值占比与主键识别检查。',
  colFieldName: '数据字段',
  colDistinct: '不重复值',
  colNullRate: '空值占比',
  colRisk: '数据质量提示',
  riskUnknownFallback: '缺值需人工复核',
  riskNormal: '正常',
  sampleRows: '抽样条数',
  pkCandidate: '识别主键',
  readonlyProtect: '核心只读区',
  runSandbox: '执行规则演练',
  runningSandbox: '演练中...',
  exportRules: '导出规则',
  rollback: '恢复基线版本',
  fieldTreeTitle: '业务字段目录',
  materializedCols: '基础字段',
  virtualCols: '衍生字段',
  clearFieldFilter: '清除筛选',
  sandboxTitle: '业务规则演练台',
  filterAll: '全部',
  colRuleId: '规则编号',
  colSample: '判定条件',
  colResult: '演练结果',
  colDesc: '业务说明',
  unknownFallbackTag: '缺值兜底',
  evalOverviewTitle: '规则完备度',
  scoreUnit: '分',
  zeroBlockers: '0 阻塞问题',
  copied: '已复制',
  copyYaml: '复制配置',
  rulesCount: '条规则',
  skillsValidateBtn: '校验上线规范',
  validating: '校验中...',
  kpiStandard: '技能上线规范',
  kpiScriptDrift: '公共脚本待同步',
  kpiRouterGuard: '路由与异常保护',
  tabScriptDrift: '公共脚本同步',
  tabMultiRoute: '意图冲突检测',
  skillSlugPlaceholder: '输入技能代号（留空校验全部）',
  scanDrift: '检查差异',
  convergeScripts: '一键同步一致',
  runMultiRoute: '检测意图冲突',
  driftDesc: '自动比对公共脚本目录与各技能副本的校验码，发现不一致时可一键同步。',
  routeDesc: '交叉核验各技能的触发话术与排除条件，避免多技能误判或抢答。',
  registeredSkillsTitle: '已装配技能清单',
  executionLogTitle: '校验结果与技能配置',
  noExecutionYet: '点击上方规范校验、差异检查或冲突检测，查看实时核验结果。',
  redlineBanner: '只读保护红线生效：发布前自动拦截针对核心只读区 (ipc_mfg_dd) 的任何写入操作。',
  endpointsTitle: '平台接口对接清单',
  colMethod: '方式',
  colPath: '业务能力标识',
  colMappedTo: '目标平台接口',
  preflightTitle: '上线前核查与发布',
  syncTarget: '核查并发布同步',
  syncingTarget: '正在核查发布...',
  exportOffline: '导出离线部署包',
  exportingOffline: '正在打包...',
  deployModalTitle: '确认发布上线',
  deployModalDesc: '已完成核心只读区 (ipc_mfg_dd) 防误写检查与上线前配置核查，确认将当前版本发布至目标平台？',
  deployModalConfirm: '确认发布',
  kpiEvalOnline: '评测引擎连接',
  kpiRegression: '回归评测一致率',
  kpiShadowP95: '灰度响应耗时 (P95)',
  failRateLabel: '异常率',
  tabBaseline: '标准题库评测',
  tabDiff: '人工修改回流',
  tabPrr: '压测与上线报告',
  clustersTitle: '高频问题归类',
  clusterCountSuffix: '类问题',
  diffTitle: '修改对比：AI 初稿 vs 业务人员定稿',
  aiDraftLabel: 'AI 初稿',
  humanFinalLabel: '业务人员定稿',
  generateTacitBtn: '生成业务经验规则',
  exportPrrBtn: '签发上线评估报告',
  writeToRulesBtn: '沉淀至经验规则库',
  pushBaselineBtn: '同步为评测基线',
  runL5Btn: '发起灰度流量压测',
  runningL5: '压测进行中...',
  benchmarkTitle: '标准回归题库与评测结果',
  colCaseId: '题号',
  colScenario: '业务场景与核验要点',
  colExpected: '预期结果',
  colActual: '实际表现',
  colLatency: '耗时',
  colStatus: '结论',
  prrSummaryTitle: '灰度流量压测结果',
  prrGatesTitle: '上线前 5 级质检清单',
  prrDownloadMd: '下载上线评估报告 (Markdown)',
}

const en: FdeCopy = {
  pageTitle: {
    projects: 'Projects & Models',
    spec: 'Requirements & Data',
    ontology: 'Objects & Rule Lab',
    skills: 'Skills & Agents',
    platform: 'Connect & Release',
    eval: 'Evaluation & Tuning',
  },
  pageCta: {
    projects: 'Next: Data Check',
    spec: 'Next: Rule Lab',
    ontology: 'Next: Assemble Skills',
    skills: 'Next: Release',
    platform: 'Confirm Release',
    eval: 'Export Readiness Report',
  },
  switchProject: 'Switch workspace project',
  projectSwitched: 'Switched active project',
  airGapNote: 'Intranet Offline Mode',
  close: 'Close',
  cancel: 'Cancel',
  confirm: 'Confirm',
  loading: 'Loading workspace...',
  kpiActiveProjects: 'Active Projects',
  kpiIntranetLlm: 'Models Online',
  kpiGatePassRate: 'Quality Check Rate',
  kpiRedlineGuard: 'Read-Only Protection',
  projectWorkbench: 'Project Workbench',
  newProject: 'New Project',
  colProject: 'Project',
  colDomain: 'Business Line',
  colBranch: 'Branch',
  colStage: 'Delivery Stage',
  llmSectionTitle: 'Intranet Models & Connectivity Check',
  runProbe: 'Test Model Connectivity',
  probing: 'Testing...',
  probeDone: 'Connectivity Check Complete',
  probeFallback: 'Check Complete (Local Mode)',
  routedAuto: 'Reasoning · Auto-assigned',
  toolsReady: 'Tool calls supported',
  createProjectTitle: 'New Agent Project',
  createProjectDesc: 'Create standard delivery folders (requirements, rules, skills, evaluation) and initialize version history.',
  projectNameLabel: 'Project Name',
  projectSlugLabel: 'Project Code',
  createProjectSubmit: 'Create Project',
  projectCreated: 'Project created and saved',
  specEditorTitle: 'Business Requirements',
  specTab: 'Requirements (spec.yaml)',
  tacitTab: 'Expert Rules (tacit_rules.yaml)',
  saveContract: 'Save Document',
  saving: 'Saving...',
  savedContract: 'Document saved to workspace',
  unsavedChanges: 'Unsaved changes',
  dataProbeTitle: 'Masked Source Data Verification',
  dataProbeSubtitle: 'Fields with ≥ 30% missing values are highlighted for manual-review fallback',
  runDataProbe: 'Verify Sample Data',
  probingData: 'Verifying...',
  dataProbeEmpty: 'Click "Verify Sample Data" to check missing-value ratios and primary keys on masked records.',
  colFieldName: 'Field',
  colDistinct: 'Unique',
  colNullRate: 'Missing %',
  colRisk: 'Data Quality Note',
  riskUnknownFallback: 'Needs manual fallback',
  riskNormal: 'Healthy',
  sampleRows: 'Sample Rows',
  pkCandidate: 'Key Field',
  readonlyProtect: 'Read-Only Zone',
  runSandbox: 'Run Rule Check',
  runningSandbox: 'Running...',
  exportRules: 'Export Rules',
  rollback: 'Restore Baseline',
  fieldTreeTitle: 'Business Field Directory',
  materializedCols: 'Core Fields',
  virtualCols: 'Derived Fields',
  clearFieldFilter: 'Clear filter',
  sandboxTitle: 'Business Rule Simulator',
  filterAll: 'All',
  colRuleId: 'Rule ID',
  colSample: 'Condition',
  colResult: 'Outcome',
  colDesc: 'Business Meaning',
  unknownFallbackTag: 'Missing-Value Fallback',
  evalOverviewTitle: 'Rule Readiness',
  scoreUnit: 'pts',
  zeroBlockers: '0 Blockers',
  copied: 'Copied',
  copyYaml: 'Copy Config',
  rulesCount: 'rules',
  skillsValidateBtn: 'Check Release Standards',
  validating: 'Checking...',
  kpiStandard: 'Release Standard',
  kpiScriptDrift: 'Shared Scripts Pending',
  kpiRouterGuard: 'Routing & Safety Guard',
  tabScriptDrift: 'Shared Script Sync',
  tabMultiRoute: 'Intent Conflict Check',
  skillSlugPlaceholder: 'Skill code (blank checks all)',
  scanDrift: 'Check Diffs',
  convergeScripts: 'Sync All Now',
  runMultiRoute: 'Check Intent Conflicts',
  driftDesc: 'Compares shared helper scripts against each skill copy and syncs differences in one click.',
  routeDesc: 'Cross-checks trigger phrases and exclusions across skills to prevent misrouting.',
  registeredSkillsTitle: 'Assembled Skills',
  executionLogTitle: 'Check Results & Skill Config',
  noExecutionYet: 'Run a standards check, script sync check, or intent conflict check to view results.',
  redlineBanner: 'Read-only protection active: writes targeting protected zone (ipc_mfg_dd) are automatically blocked before release.',
  endpointsTitle: 'Platform Integration Endpoints',
  colMethod: 'Method',
  colPath: 'Capability Key',
  colMappedTo: 'Target Endpoint',
  preflightTitle: 'Pre-Release Check & Publish',
  syncTarget: 'Check & Publish',
  syncingTarget: 'Publishing...',
  exportOffline: 'Export Offline Package',
  exportingOffline: 'Packaging...',
  deployModalTitle: 'Confirm Production Release',
  deployModalDesc: 'Read-only zone (ipc_mfg_dd) protection and pre-release checks passed. Publish this version to the target platform?',
  deployModalConfirm: 'Confirm Release',
  kpiEvalOnline: 'Evaluation Engine',
  kpiRegression: 'Regression Pass Rate',
  kpiShadowP95: 'Canary Latency (P95)',
  failRateLabel: 'Error rate',
  tabBaseline: 'Standard Benchmarks',
  tabDiff: 'Human Edit Feedback',
  tabPrr: 'Load Test & Sign-off',
  clustersTitle: 'Top Issue Categories',
  clusterCountSuffix: 'categories',
  diffTitle: 'Edit Comparison: AI Draft vs Business Final',
  aiDraftLabel: 'AI Draft',
  humanFinalLabel: 'Business Final',
  generateTacitBtn: 'Draft Expert Rule',
  exportPrrBtn: 'Export Readiness Report',
  writeToRulesBtn: 'Save to Expert Rules',
  pushBaselineBtn: 'Sync to Baseline Suite',
  runL5Btn: 'Run Canary Load Test',
  runningL5: 'Testing...',
  benchmarkTitle: 'Standard Regression Benchmark Suite',
  colCaseId: 'Case ID',
  colScenario: 'Business Scenario & Check',
  colExpected: 'Expected',
  colActual: 'Actual',
  colLatency: 'Latency',
  colStatus: 'Result',
  prrSummaryTitle: 'Canary Load Test Metrics',
  prrGatesTitle: '5-Stage Pre-Release Quality Checklist',
  prrDownloadMd: 'Download Readiness Report (Markdown)',
}

export function getFdeCopy(locale: StudioLocaleCode): FdeCopy {
  return locale === 'en' ? en : zh
}
