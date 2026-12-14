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

export interface FdeRoleInfo {
  id: FdeUserRole
  labelZh: string
  labelEn: string
  badgeZh: string
  badgeEn: string
  descZh: string
  descEn: string
  readOnly: boolean
  permissions: readonly FdePermission[]
}

export const CLIENT_ROLES: Record<FdeUserRole, FdeRoleInfo> = {
  fde_engineer: {
    id: 'fde_engineer',
    labelZh: '交付工程师',
    labelEn: 'Delivery Engineer',
    badgeZh: '实施交付',
    badgeEn: 'Delivery',
    descZh: '负责搭建项目、接入行内模型、维护业务规则与技能配置、推送测试/预发环境并运行评测。',
    descEn: 'Builds projects, connects models, manages rules & skills, deploys staging & runs evaluations.',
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
    badgeZh: '需求与口径',
    badgeEn: 'Business',
    descZh: '负责编辑业务需求、确认多源数据口径与标准案例、演练规则、沉淀业务经验并复核效果。',
    descEn: 'Defines requirements, data priorities & benchmark cases, tests rules & reviews outputs.',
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
    badgeZh: '全局治理',
    badgeEn: 'Admin',
    descZh: '拥有全流程管理权限，包括行内模型密钥管理、只读数据保护策略、版本合并及生产发布审批。',
    descEn: 'Full governance authority including model keys, read-only data guardrails & production release.',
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
    labelZh: '审计与验收方',
    labelEn: 'Auditor / Sign-off',
    badgeZh: '合规验收',
    badgeEn: 'Audit',
    descZh: '只读核验项目交付材料与全过程留痕，可完成人工复核签字并导出带防篡改校验码的上线评估报告。',
    descEn: 'Inspects audit trail, signs off human reviews & exports verifiable release readiness reports.',
    readOnly: false,
    permissions: ['project:read', 'eval:review', 'prr:export'],
  },
  observer: {
    id: 'observer',
    labelZh: '只读访客',
    labelEn: 'Read-Only Viewer',
    badgeZh: '仅查看',
    badgeEn: 'View Only',
    descZh: '仅限查看全流程进展、数据核验、规则演练与评测结果，所有修改与发布操作均已受限。',
    descEn: 'Read-only access across all views; edits and releases are disabled.',
    readOnly: true,
    permissions: ['project:read'],
  },
}

export const CLIENT_ROLE_LIST: readonly FdeRoleInfo[] = [
  CLIENT_ROLES.fde_engineer,
  CLIENT_ROLES.biz_expert,
  CLIENT_ROLES.platform_admin,
  CLIENT_ROLES.auditor,
  CLIENT_ROLES.observer,
]

export function canPerform(role: FdeUserRole, perm: FdePermission): boolean {
  return CLIENT_ROLES[role].permissions.includes(perm)
}

export function getDeniedGuidance(
  role: FdeUserRole,
  perm: FdePermission,
  locale: 'zh' | 'en',
): { title: string; detail: string } {
  const info = CLIENT_ROLES[role]
  if (perm === 'deploy:prod') {
    return locale === 'zh'
      ? {
          title: `当前岗位无生产发布权限（${info.labelZh}）`,
          detail: '生产发布需在上线前各项检查全部通过后，由「平台管理员」解锁执行。建议先发布至「预发演练」环境，或由右上角切换为平台管理员审批上线。',
        }
      : {
          title: `Production release restricted (${info.labelEn})`,
          detail: 'Only Platform Admin can unlock production release after all readiness checks pass. Deploy to staging first or switch to Platform Admin.',
        }
  }
  return locale === 'zh'
    ? {
        title: `当前岗位「${info.labelZh}」暂不支持此修改操作`,
        detail: '可通过右上角岗位菜单切换具备对应权限的视图，或联系项目负责人协助处理。',
      }
    : {
        title: `Action restricted for "${info.labelEn}"`,
        detail: 'Switch to an authorized role in the top-right menu or request owner sign-off.',
      }
}
