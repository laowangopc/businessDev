export const NS = 'fdeWorkbench' as const

export const zh = {
  'panel.projects': '项目与模型配置',
  'panel.spec': '需求与数据核验',
  'panel.ontology': '对象与规则演练',
  'panel.skills': '技能与智能体装配',
  'panel.deploy': '平台对接与发布',
  'panel.eval': '效果评测与优化',
} as const

export const en: Record<keyof typeof zh, string> = {
  'panel.projects': 'Projects & Models',
  'panel.spec': 'Requirements & Data',
  'panel.ontology': 'Objects & Rule Lab',
  'panel.skills': 'Skills & Agents',
  'panel.deploy': 'Connect & Release',
  'panel.eval': 'Evaluation & Tuning',
}

export type FdeLocaleKey = keyof typeof zh
