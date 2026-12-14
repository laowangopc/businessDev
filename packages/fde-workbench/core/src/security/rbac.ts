export type FdeUserRole =
  | 'fde_engineer'
  | 'biz_expert'
  | 'platform_admin'
  | 'auditor'
  | 'observer'

export type FdePermission =
  | 'project:read'
  | 'project:write'
  | 'project:delete'
  | 'branch:merge'
  | 'llm:manage'
  | 'llm:probe'
  | 'spec:edit'
  | 'spec:freeze'
  | 'data:probe'
  | 'ontology:edit'
  | 'ontology:sandbox'
  | 'skills:edit'
  | 'skills:validate'
  | 'adapter:manage'
  | 'deploy:staging'
  | 'deploy:prod'
  | 'eval:run'
  | 'eval:review'
  | 'prr:export'

export interface FdeRoleMeta {
  id: FdeUserRole
  labelZh: string
  labelEn: string
  summaryZh: string
  summaryEn: string
  readOnly: boolean
  permissions: readonly FdePermission[]
}

export const FDE_ROLES: Record<FdeUserRole, FdeRoleMeta> = {
  fde_engineer: {
    id: 'fde_engineer',
    labelZh: 'FDE 工程师',
    labelEn: 'FDE Engineer',
    summaryZh: '全链路工程构建、模型探测、沙箱验证、预发同步与回归压测',
    summaryEn: 'End-to-end engineering, LLM probe, sandbox, staging sync & eval',
    readOnly: false,
    permissions: [
      'project:read',
      'project:write',
      'project:delete',
      'branch:merge',
      'llm:manage',
      'llm:probe',
      'spec:edit',
      'spec:freeze',
      'data:probe',
      'ontology:edit',
      'ontology:sandbox',
      'skills:edit',
      'skills:validate',
      'adapter:manage',
      'deploy:staging',
      'eval:run',
      'eval:review',
      'prr:export',
    ],
  },
  biz_expert: {
    id: 'biz_expert',
    labelZh: '业务专家',
    labelEn: 'Domain Expert',
    summaryZh: '负责需求 Spec、冲突仲裁、黄金样本标注、隐形规则萃取与人工复核',
    summaryEn: 'Owns Spec, arbitration, golden cases, tacit rules & human review',
    readOnly: false,
    permissions: [
      'project:read',
      'spec:edit',
      'spec:freeze',
      'data:probe',
      'ontology:sandbox',
      'eval:review',
      'prr:export',
    ],
  },
  platform_admin: {
    id: 'platform_admin',
    labelZh: '平台管理员',
    labelEn: 'Platform Admin',
    summaryZh: '管理内网算力、目标平台适配器、保护域策略、门禁合并与生产发布',
    summaryEn: 'Manages intranet LLMs, adapters, protected domains & prod release',
    readOnly: false,
    permissions: [
      'project:read',
      'project:write',
      'project:delete',
      'branch:merge',
      'llm:manage',
      'llm:probe',
      'spec:edit',
      'spec:freeze',
      'data:probe',
      'ontology:edit',
      'ontology:sandbox',
      'skills:edit',
      'skills:validate',
      'adapter:manage',
      'deploy:staging',
      'deploy:prod',
      'eval:run',
      'eval:review',
      'prr:export',
    ],
  },
  auditor: {
    id: 'auditor',
    labelZh: '审计 / 验收方',
    labelEn: 'Auditor / Sign-off',
    summaryZh: '核验 L0–L5 门禁证据链、执行人工复核审签并导出带摘要 PRR 报告',
    summaryEn: 'Audits L0–L5 evidence chain, signs off reviews & exports PRR',
    readOnly: false,
    permissions: ['project:read', 'eval:review', 'prr:export'],
  },
  observer: {
    id: 'observer',
    labelZh: '只读观察者',
    labelEn: 'Read-Only Observer',
    summaryZh: '只读浏览全链路资产、探查报告、沙箱与评测大盘，不可修改或发布',
    summaryEn: 'Read-only access to all assets, sandbox & eval reports',
    readOnly: true,
    permissions: ['project:read'],
  },
}

export const FDE_ROLE_LIST: readonly FdeRoleMeta[] = [
  FDE_ROLES.fde_engineer,
  FDE_ROLES.biz_expert,
  FDE_ROLES.platform_admin,
  FDE_ROLES.auditor,
  FDE_ROLES.observer,
]

export function normalizeFdeRole(raw?: string | null): FdeUserRole {
  const val = (raw ?? '').trim().toLowerCase()
  if (
    val === 'fde_engineer' ||
    val === 'biz_expert' ||
    val === 'platform_admin' ||
    val === 'auditor' ||
    val === 'observer'
  ) {
    return val
  }
  return 'fde_engineer'
}

export function hasFdePermission(role: FdeUserRole, permission: FdePermission): boolean {
  return FDE_ROLES[role].permissions.includes(permission)
}

export interface PermissionCheckResult {
  allowed: boolean
  role: FdeUserRole
  permission: FdePermission
  reasonZh: string
  nextStepZh: string
  reasonEn: string
  nextStepEn: string
}

const NEXT_STEP_BY_PERM: Record<FdePermission, { zh: string; en: string }> = {
  'project:read': { zh: '请联系管理员开通项目访问权限。', en: 'Request project read access from an admin.' },
  'project:write': {
    zh: '请切换为「FDE 工程师」或「平台管理员」角色后重试，或联系项目负责人创建/修改。',
    en: 'Switch to FDE Engineer or Platform Admin to create or modify projects.',
  },
  'project:delete': {
    zh: '删除项目需「FDE 工程师」或「平台管理员」权限并完成二次确认。',
    en: 'Deleting projects requires FDE Engineer or Platform Admin with confirmation.',
  },
  'branch:merge': {
    zh: '分支门禁合并与回滚需「FDE 工程师」或「平台管理员」执行。',
    en: 'Gated merge and rollback require FDE Engineer or Platform Admin.',
  },
  'llm:manage': {
    zh: '内网算力配置需「FDE 工程师」或「平台管理员」权限，业务方可直接查看当前路由状态。',
    en: 'Managing intranet LLMs requires FDE Engineer or Platform Admin.',
  },
  'llm:probe': {
    zh: '运行 3 秒算力探针需「FDE 工程师」或「平台管理员」权限。',
    en: 'Running 3s LLM probes requires FDE Engineer or Platform Admin.',
  },
  'spec:edit': {
    zh: '编辑 Spec、隐形规则与冲突仲裁需「FDE 工程师」「业务专家」或「平台管理员」权限。',
    en: 'Editing Spec and arbitration requires FDE Engineer, Domain Expert, or Platform Admin.',
  },
  'spec:freeze': {
    zh: '冻结 Spec 基线需「FDE 工程师」「业务专家」或「平台管理员」共同确认。',
    en: 'Freezing Spec requires FDE Engineer, Domain Expert, or Platform Admin.',
  },
  'data:probe': {
    zh: '执行样本数据探查需「FDE 工程师」「业务专家」或「平台管理员」权限。',
    en: 'Running data probe requires FDE Engineer, Domain Expert, or Platform Admin.',
  },
  'ontology:edit': {
    zh: '增删改本体规则或冻结版本需「FDE 工程师」或「平台管理员」权限，业务专家可先在 Spec 侧提交规则建议。',
    en: 'Editing ontology rules requires FDE Engineer or Platform Admin.',
  },
  'ontology:sandbox': {
    zh: '运行三值沙箱需「FDE 工程师」「业务专家」或「平台管理员」权限。',
    en: 'Running three-value sandbox requires FDE Engineer, Domain Expert, or Platform Admin.',
  },
  'skills:edit': {
    zh: '编辑 Skill 契约与 Agent 路由矩阵需「FDE 工程师」或「平台管理员」权限。',
    en: 'Editing Skill/Agent contracts requires FDE Engineer or Platform Admin.',
  },
  'skills:validate': {
    zh: '执行 v2.1.0 校验与脚本收敛需「FDE 工程师」或「平台管理员」权限。',
    en: 'Validating Skills requires FDE Engineer or Platform Admin.',
  },
  'adapter:manage': {
    zh: '管理平台适配器与保护域配置需「FDE 工程师」或「平台管理员」权限。',
    en: 'Managing platform adapters requires FDE Engineer or Platform Admin.',
  },
  'deploy:staging': {
    zh: '触发测试/预发环境同步需「FDE 工程师」或「平台管理员」权限。',
    en: 'Syncing staging environments requires FDE Engineer or Platform Admin.',
  },
  'deploy:prod': {
    zh: '生产环境发布受高危发布锁保护，仅「平台管理员」可在通过 L0–L4 门禁后解锁发布。',
    en: 'Production deployment is restricted to Platform Admin after L0–L4 gates pass.',
  },
  'eval:run': {
    zh: '发起 8798 回归批次或 L5 影子压测需「FDE 工程师」或「平台管理员」权限。',
    en: 'Triggering 8798 batches or L5 replay requires FDE Engineer or Platform Admin.',
  },
  'eval:review': {
    zh: '提交人工复核结论需「审计/验收方」「业务专家」「FDE 工程师」或「平台管理员」权限。',
    en: 'Submitting human reviews requires Auditor, Domain Expert, FDE Engineer, or Platform Admin.',
  },
  'prr:export': {
    zh: '导出带 SHA-256 摘要的 PRR 报告需非只读角色（审计方/业务专家/工程师/管理员）。',
    en: 'Exporting signed PRR reports requires a non-observer role.',
  },
}

export function checkFdePermission(role: FdeUserRole, permission: FdePermission): PermissionCheckResult {
  const allowed = hasFdePermission(role, permission)
  const meta = FDE_ROLES[role]
  const next = NEXT_STEP_BY_PERM[permission]
  return {
    allowed,
    role,
    permission,
    reasonZh: allowed
      ? `角色「${meta.labelZh}」已授权执行 ${permission}`
      : `当前角色「${meta.labelZh}」无权执行该操作 (${permission})`,
    nextStepZh: next.zh,
    reasonEn: allowed
      ? `Role "${meta.labelEn}" is authorized for ${permission}`
      : `Role "${meta.labelEn}" cannot perform this action (${permission})`,
    nextStepEn: next.en,
  }
}
