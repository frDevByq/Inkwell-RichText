import react from '@vitejs/plugin-react'
import { defaultClientConditions, defineConfig } from 'vite'

// 仓库内部解析到 src：exports 的 source 条件优先于 types / import（dist）
export default defineConfig({
  plugins: [react()],
  resolve: { conditions: ['source', ...defaultClientConditions] },
  server: { port: 5273 },
})
