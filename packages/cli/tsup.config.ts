import { defineConfig } from 'tsup'

// 打成单个文件：工作区包和第三方依赖都内联，`node dist/cli.js` 即可运行
// 工作区包解析到 src（exports 的 source 条件），不依赖 dist 是否已构建
export default defineConfig({
  entry: { cli: 'src/cli.ts' },
  format: 'esm',
  platform: 'node',
  target: 'node22',
  clean: true,
  noExternal: [/.*/],
  esbuildOptions(options) {
    options.conditions = ['source']
  },
  banner: { js: "#!/usr/bin/env node\nimport { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
})
