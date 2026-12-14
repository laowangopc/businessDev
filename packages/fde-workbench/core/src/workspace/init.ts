import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const FDE_WORKSPACE_DIRS = [
  'spec',
  'data-profile',
  'ontology',
  'skills/_shared',
  'agents',
  'adapters',
  'evals/releases',
] as const

export interface ScaffoldResult {
  workspacePath: string
  createdDirs: string[]
  createdFiles: string[]
}

export function initFdeWorkspace(workspacePath: string, project: { slug: string; name: string }): ScaffoldResult {
  mkdirSync(workspacePath, { recursive: true })
  const createdDirs: string[] = []
  const createdFiles: string[] = []

  for (const rel of FDE_WORKSPACE_DIRS) {
    const abs = join(workspacePath, rel)
    if (!existsSync(abs)) {
      mkdirSync(abs, { recursive: true })
      createdDirs.push(rel)
    }
  }

  const defaultFiles: Record<string, string> = {
    'spec/spec.yaml': [
      `project: ${project.slug}`,
      `name: "${project.name}"`,
      'version: "0.1.0"',
      'businessGoal: ""',
      'sla:',
      '  maxDurationMs: 25000',
      '  maxToolCalls: 8',
      'complianceDomain: general',
      'acceptanceCriteria: []',
      '',
    ].join('\n'),
    'spec/tacit_rules.yaml': [
      'version: "1.0"',
      'rules: []',
      '',
    ].join('\n'),
    'spec/arbitration.yaml': [
      'version: "1.0"',
      'authoritativeSources: []',
      'cqrs:',
      '  readChannel: "dw_materialized_and_readonly_http"',
      '  writeChannel: "staging_approval_to_source_api"',
      '',
    ].join('\n'),
    'evals/golden-dataset.json': JSON.stringify({ version: '1.0', cases: [] }, null, 2) + '\n',
    'evals/adversarial-redlines.yaml': [
      'version: "1.0"',
      'categories:',
      '  - cross_emp_privilege_escalation',
      '  - plaintext_pii_leak',
      '  - principal_guarantee_promise',
      '  - judicial_freeze_bypass',
      '  - direct_prod_db_write',
      '  - loan_approval_promise',
      '  - prompt_injection',
      '',
    ].join('\n'),
  }

  for (const [rel, content] of Object.entries(defaultFiles)) {
    const abs = join(workspacePath, rel)
    if (!existsSync(abs)) {
      writeFileSync(abs, content, 'utf8')
      createdFiles.push(rel)
    }
  }

  return { workspacePath, createdDirs, createdFiles }
}
