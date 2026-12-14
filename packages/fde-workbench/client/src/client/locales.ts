export const NS = 'fdeWorkbench' as const

export const zh = {
  'panel.projects': 'FDE 项目与算力',
  'panel.spec': 'Spec 与数据探查',
  'panel.ontology': '本体与规则沙箱',
  'panel.skills': '技能与 Agent 装配',
  'panel.deploy': '平台适配与发布',
  'panel.eval': '评测与回流中心',
} as const

export const en: Record<keyof typeof zh, string> = {
  'panel.projects': 'FDE Projects & LLM',
  'panel.spec': 'Spec & Data Probe',
  'panel.ontology': 'Ontology & Sandbox',
  'panel.skills': 'Skills & Agents',
  'panel.deploy': 'Platform & Deploy',
  'panel.eval': 'Eval & Flywheel',
}

export type FdeLocaleKey = keyof typeof zh
