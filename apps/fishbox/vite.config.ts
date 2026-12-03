import { defineConfig } from 'vite'

// Port is fixed because tauri.conf.json points at it.
export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  build: { target: 'es2022', outDir: 'dist' },
})
