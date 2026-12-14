import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export interface ToolchainPaths {
  pythonBin: string
  ontologyBuilderRoot: string
  skillCreatorRoot: string
  bompEvaluatorRoot: string
}

export function resolveToolchainPaths(env: NodeJS.ProcessEnv = process.env): ToolchainPaths {
  const toolsRoot = env.FDE_TOOLS_ROOT ?? 'E:\\屹通\\tools'
  return {
    pythonBin: env.FDE_PYTHON_BIN ?? 'python',
    ontologyBuilderRoot: env.FDE_ONTOLOGY_BUILDER_DIR ?? join(toolsRoot, 'ontology-builder'),
    skillCreatorRoot: env.FDE_SKILL_CREATOR_DIR ?? join(toolsRoot, 'skill-creator'),
    bompEvaluatorRoot: env.FDE_BOMP_EVALUATOR_DIR ?? join(toolsRoot, 'bomp-agent-evaluator'),
  }
}

export interface ScriptExecutionResult {
  ok: boolean
  exitCode: number
  scriptPath: string
  args: string[]
  durationMs: number
  stdout: string
  stderr: string
  parsedJson: unknown | null
  missingScript?: boolean
}

function tryParseJson(stdout: string): unknown | null {
  const trimmed = stdout.trim()
  if (!trimmed) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

export async function runPythonScript(
  scriptPath: string,
  args: string[],
  options?: { cwd?: string; timeoutMs?: number; pythonBin?: string; env?: NodeJS.ProcessEnv },
): Promise<ScriptExecutionResult> {
  const startedAt = Date.now()
  if (!existsSync(scriptPath)) {
    return {
      ok: false,
      exitCode: -1,
      scriptPath,
      args,
      durationMs: 0,
      stdout: '',
      stderr: `确定性工具脚本不存在: ${scriptPath}`,
      parsedJson: null,
      missingScript: true,
    }
  }
  const pythonBin = options?.pythonBin ?? resolveToolchainPaths().pythonBin
  try {
    const { stdout, stderr } = await execFileAsync(pythonBin, [scriptPath, ...args], {
      cwd: options?.cwd,
      timeout: options?.timeoutMs ?? 60_000,
      windowsHide: true,
      maxBuffer: 10 * 1024 * 1024,
      env: { ...process.env, PYTHONUTF8: '1', ...(options?.env ?? {}) },
    })
    return {
      ok: true,
      exitCode: 0,
      scriptPath,
      args,
      durationMs: Date.now() - startedAt,
      stdout,
      stderr,
      parsedJson: tryParseJson(stdout),
    }
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string; message?: string }
    const stdout = e.stdout ?? ''
    const stderr = e.stderr ?? e.message ?? String(err)
    return {
      ok: false,
      exitCode: typeof e.code === 'number' ? e.code : 1,
      scriptPath,
      args,
      durationMs: Date.now() - startedAt,
      stdout,
      stderr,
      parsedJson: tryParseJson(stdout),
    }
  }
}

export async function runOntologyHealthCheck(
  ontologyDir: string,
  paths = resolveToolchainPaths(),
): Promise<ScriptExecutionResult> {
  const scriptPath = join(paths.ontologyBuilderRoot, 'scripts', 'bomp_health_check.py')
  return runPythonScript(scriptPath, [ontologyDir, '--json'], { pythonBin: paths.pythonBin })
}

export async function runOntologyRuleSandbox(
  ontologyDir: string,
  casesPath?: string,
  paths = resolveToolchainPaths(),
): Promise<ScriptExecutionResult> {
  const scriptPath = join(paths.ontologyBuilderRoot, 'scripts', 'run_rule_sandbox.py')
  const args = casesPath ? [ontologyDir, '--cases', casesPath, '--json'] : [ontologyDir, '--json']
  return runPythonScript(scriptPath, args, { pythonBin: paths.pythonBin })
}

export async function runSkillProductionValidate(
  skillDir: string,
  paths = resolveToolchainPaths(),
): Promise<ScriptExecutionResult> {
  const scriptPath = join(paths.skillCreatorRoot, 'scripts', 'validate_ontology_skill.py')
  return runPythonScript(scriptPath, [skillDir, '--profile', 'production', '--json'], {
    pythonBin: paths.pythonBin,
  })
}

export async function runSkillMultiRouteCheck(
  skillsRoot: string,
  paths = resolveToolchainPaths(),
): Promise<ScriptExecutionResult> {
  const scriptPath = join(paths.skillCreatorRoot, 'scripts', 'check_multi_route.py')
  return runPythonScript(scriptPath, [skillsRoot, '--json'], { pythonBin: paths.pythonBin })
}

export async function runOntologyTaxonomyValidate(
  ontologyDir: string,
  paths = resolveToolchainPaths(),
): Promise<ScriptExecutionResult> {
  const scriptPath = join(paths.ontologyBuilderRoot, 'scripts', 'validate_domain_taxonomy.py')
  return runPythonScript(scriptPath, [ontologyDir, '--json'], { pythonBin: paths.pythonBin })
}

export async function runOntologyCqClosure(
  ontologyDir: string,
  paths = resolveToolchainPaths(),
): Promise<ScriptExecutionResult> {
  const scriptPath = join(paths.ontologyBuilderRoot, 'scripts', 'verify_cq_closure.py')
  return runPythonScript(scriptPath, [ontologyDir, '--json'], { pythonBin: paths.pythonBin })
}

export async function runSkillQuickValidate(
  skillDir: string,
  paths = resolveToolchainPaths(),
): Promise<ScriptExecutionResult> {
  const scriptPath = join(paths.skillCreatorRoot, 'scripts', 'quick_validate.py')
  return runPythonScript(scriptPath, [skillDir, '--json'], { pythonBin: paths.pythonBin })
}

export async function runBompPreflight(
  args: string[],
  paths = resolveToolchainPaths(),
): Promise<ScriptExecutionResult> {
  const scriptPath = join(paths.bompEvaluatorRoot, 'scripts', 'preflight_check.py')
  return runPythonScript(scriptPath, args, { pythonBin: paths.pythonBin })
}

export async function runBompL3Eval(
  args: string[],
  paths = resolveToolchainPaths(),
): Promise<ScriptExecutionResult> {
  const scriptPath = join(paths.bompEvaluatorRoot, 'scripts', 'run_bomp_eval.py')
  return runPythonScript(scriptPath, args, { pythonBin: paths.pythonBin })
}

export async function runExportWorkbenchBundle(
  args: string[],
  paths = resolveToolchainPaths(),
): Promise<ScriptExecutionResult> {
  const scriptPath = join(paths.bompEvaluatorRoot, 'scripts', 'export_workbench_bundle.py')
  return runPythonScript(scriptPath, args, { pythonBin: paths.pythonBin })
}
