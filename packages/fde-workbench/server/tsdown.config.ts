import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  outDir: 'lib',
  clean: false,
  dts: false,
  platform: 'node',
  external: [
    '@deepseek-ai/cordis',
    '@deepseek-ai/dsh-host-webserver',
    '@deepseek-ai/dsh-fde-workbench-core',
    '@deepseek-ai/dsh-fde-workbench-llm-intranet',
    '@deepseek-ai/dsh-fde-workbench-runner',
    '@deepseek-ai/dsh-fde-workbench-platform-adapters',
    '@deepseek-ai/dsh-fde-workbench-eval-bridge',
  ],
})
