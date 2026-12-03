import react from '@vitejs/plugin-react'
import { defaultClientConditions, defineConfig } from 'vite'

// base './'：产物放进 Android assets/inkwell/ 后用相对路径加载资源
// resolve.conditions：仓库内部解析到 src（exports 的 source 条件）
export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: { conditions: ['source', ...defaultClientConditions] },
  server: { port: 5274 },
  build: { outDir: 'dist', emptyOutDir: true },
})
