import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import {
  convergeSharedScripts,
  detectScriptDrift,
  generateQueryRecipes,
  profileSampleTables,
  resolveToolchainPaths,
  runOntologyHealthCheck,
} from './index.ts'

describe('packages/fde-workbench/runner', () => {
  it('profiles sample tables, flags >=30% null columns, and writes data_profile.json & gap_analysis.md', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fde-runner-profile-'))
    try {
      const res = profileSampleTables(dir, {
        sourceName: 'retail_crm_dw',
        tables: {
          dws_cust: [
            { cust_id: 'C1', city_level: 'T1', risk_flag: null },
            { cust_id: 'C2', city_level: null, risk_flag: null },
            { cust_id: 'C3', city_level: null, risk_flag: 'LOW' },
          ],
        },
      })
      assert.ok(existsSync(res.profilePath))
      assert.ok(existsSync(res.gapAnalysisPath))
      const tbl = res.snapshot.tables[0]!
      assert.equal(tbl.primaryKeyCandidate, 'cust_id')
      const cityCol = tbl.columns.find((c) => c.name === 'city_level')
      assert.ok(cityCol && cityCol.nullRate > 0.6)
      const gapMd = readFileSync(res.gapAnalysisPath, 'utf8')
      assert.ok(gapMd.includes('UNKNOWN'))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('scans materialized ontology_schema.json and generates strict-whitelist query-recipes.yaml', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fde-runner-recipe-'))
    try {
      const schemaDir = join(dir, 'ontology', 'retail_crm_dw', 'schema')
      mkdirSync(schemaDir, { recursive: true })
      writeFileSync(
        join(schemaDir, 'ontology_schema.json'),
        JSON.stringify({
          objectTypes: [
            {
              id: 'RetailCustomer',
              tableName: 'dws_retail_cust',
              properties: [
                { name: 'cust_id', materialized: true },
                { name: 'aum_balance', materialized: true },
                { name: 'virtual_rank', materialized: false },
              ],
            },
          ],
        }),
        'utf8',
      )
      const gen = generateQueryRecipes(dir, 'retail_crm_dw')
      assert.ok(existsSync(gen.outputPath))
      assert.equal(gen.objects.length, 1)
      assert.deepEqual(gen.objects[0]?.fields, ['cust_id', 'aum_balance'])
      assert.ok(gen.yaml.includes('strictWhitelist: true'))
      assert.ok(!gen.yaml.includes('virtual_rank'))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('detects _shared script SHA-256 drift across skills and converges copies back to canonical source', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fde-runner-drift-'))
    try {
      const sharedDir = join(dir, 'skills', '_shared')
      const skillAScripts = join(dir, 'skills', 'skill-a', 'scripts')
      const skillBScripts = join(dir, 'skills', 'skill-b', 'scripts')
      mkdirSync(sharedDir, { recursive: true })
      mkdirSync(skillAScripts, { recursive: true })
      mkdirSync(skillBScripts, { recursive: true })

      writeFileSync(join(sharedDir, 'ont_client.py'), 'VERSION = "2.1.0"\n', 'utf8')
      writeFileSync(join(skillAScripts, 'ont_client.py'), 'VERSION = "2.1.0"\n', 'utf8')
      writeFileSync(join(skillBScripts, 'ont_client.py'), 'VERSION = "1.0.0-drifted"\n', 'utf8')

      const before = detectScriptDrift(dir)
      assert.equal(before.driftCount, 1)

      const converged = convergeSharedScripts(dir)
      assert.equal(converged.syncedFiles.length, 1)
      assert.equal(converged.report.driftCount, 0)
      assert.equal(readFileSync(join(skillBScripts, 'ont_client.py'), 'utf8'), 'VERSION = "2.1.0"\n')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('resolves toolchain paths cleanly and reports missing external scripts gracefully', async () => {
    const paths = resolveToolchainPaths({ FDE_TOOLS_ROOT: '/nonexistent/fde-tools' })
    assert.ok(paths.ontologyBuilderRoot.includes('ontology-builder'))
    const result = await runOntologyHealthCheck('/nonexistent/ont', paths)
    assert.equal(result.ok, false)
    assert.equal(result.missingScript, true)
  })
})
