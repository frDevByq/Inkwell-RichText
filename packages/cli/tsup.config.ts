import { defineConfig } from 'tsup'

// 打成单个文件：工作区包和第三方依赖都内联，`node dist/cli.js` 即可运行
export default defineConfig({
  entry: { cli: 'src/cli.ts' },
  format: 'esm',
  platform: 'node',
  target: 'node22',
  clean: true,
  noExternal: [/.*/],
  banner: { js: "#!/usr/bin/env node\nimport { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
})
