import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base './'：产物放进 Android assets/inkwell/ 后用相对路径加载资源
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: 5274 },
  build: { outDir: 'dist', emptyOutDir: true },
})
