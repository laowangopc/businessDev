import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  outDir: 'lib',
  clean: false,
  dts: false,
  platform: 'node',
  external: ['@deepseek-ai/dsh-fde-workbench-core'],
})
