import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WAREHOUSE_DATASETS,
  buildPrrMarkdownExport,
  computeSandboxScore,
  filterSandboxRules,
  getStageIndexForPage,
  validateNewProjectInput,
} from './studio-data'

test('filterSandboxRules filters by result and selected field accurately', () => {
  const rules = WAREHOUSE_DATASETS.retail_crm_dw!.rules
  assert.equal(filterSandboxRules(rules, 'ALL', null).length, 6)
  assert.equal(filterSandboxRules(rules, 'HIT', null).length, 3)
  assert.equal(filterSandboxRules(rules, 'UNKNOWN', null).length, 1)
  assert.equal(filterSandboxRules(rules, 'ALL', 'city_level').length, 1)
  assert.equal(filterSandboxRules(rules, 'HIT', 'city_level').length, 0)
})

test('computeSandboxScore computes deterministic readiness score and counts', () => {
  const rules = WAREHOUSE_DATASETS.retail_crm_dw!.rules
  const summary = computeSandboxScore(rules)
  assert.equal(summary.hitCount, 3)
  assert.equal(summary.missCount, 2)
  assert.equal(summary.unknownCount, 1)
  assert.equal(summary.blockerCount, 0)
  assert.equal(summary.score, 98)
  assert.equal(computeSandboxScore([]).score, 0)
})

test('validateNewProjectInput catches empty names, invalid slugs, and duplicates', () => {
  assert.ok(validateNewProjectInput('valid-slug', '', [], 'en')?.includes('name'))
  assert.ok(validateNewProjectInput('Bad Slug!', 'Test', [], 'en')?.includes('Slug'))
  assert.ok(validateNewProjectInput('retail-crm', 'Duplicate', ['retail-crm'], 'en')?.includes('exists'))
  assert.equal(validateNewProjectInput('wealth-ops', 'Wealth Ops', ['retail-crm'], 'en'), null)
})

test('getStageIndexForPage maps every FDE page to its pipeline index', () => {
  assert.equal(getStageIndexForPage('projects'), 0)
  assert.equal(getStageIndexForPage('spec'), 1)
  assert.equal(getStageIndexForPage('ontology'), 2)
  assert.equal(getStageIndexForPage('skills'), 3)
  assert.equal(getStageIndexForPage('platform'), 4)
  assert.equal(getStageIndexForPage('eval'), 5)
})

test('buildPrrMarkdownExport produces structured markdown with project metadata', () => {
  const md = buildPrrMarkdownExport({
    projectName: '零售CRM智能体',
    projectSlug: 'retail-crm',
    branch: 'main',
    p95Ms: 1240,
    failRatePct: 0.4,
    consistencyPct: 94.5,
    digest: 'abc1234567',
  })
  assert.ok(md.includes('retail-crm'))
  assert.ok(md.includes('1240 ms'))
  assert.ok(md.includes('abc1234567'))
})
