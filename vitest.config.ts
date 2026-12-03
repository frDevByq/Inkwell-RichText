import { defineConfig } from 'vitest/config'

// 仓库内部解析到 src：source 条件；其余为 vite 的 defaultClientConditions（根目录无法直接 import vite，故内联）
export default defineConfig({
  resolve: {
    conditions: ['source', 'module', 'browser', 'development|production'],
  },
  test: {
    include: ['packages/*/src/**/*.test.ts'],
    environment: 'jsdom',
  },
})
