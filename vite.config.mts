import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: 'src/ecran',
  base: './',
  plugins: [react()],
  build: { outDir: '../../dist/ecran', emptyOutDir: true, target: 'chrome150' },
})
