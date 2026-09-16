import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // 与目录名一致（原为 '/rg/'，与项目名 sl 不符，也容易被误认为部署路径）
  base: '/sl/',
})
