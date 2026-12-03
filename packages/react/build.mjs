// 直接用 esbuild 打包：tsup 内置的 postcss 插件会接管所有 .css，按普通 CSS 处理，
// 导致 *.module.css 既不生成局部类名（JS 侧映射为空对象），又把 .btn 等原始类名泄漏为全局样式。
// esbuild 默认把 .module.css 按 local-css 处理，类名带文件前缀，并支持 :global()。
import { rmSync } from 'node:fs'
import { build } from 'esbuild'

rmSync('dist', { recursive: true, force: true })

await build({
  entryPoints: ['src/index.ts'],
  outdir: 'dist',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  packages: 'external',
  logLevel: 'info',
})
