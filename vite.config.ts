import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 這些路徑由 Pages Functions 處理；開發時 vite 把它們轉給 `npm run dev:api`（wrangler pages dev）。
const API_TARGET = 'http://127.0.0.1:11001'
const API_PATHS = ['/mcp', '/register', '/authorize', '/token', '/.well-known', '/api']

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue()],
  // 網頁資源輸出到 dist/client（Pages 後台的「建置輸出目錄」也設這個，與 JaNote 一致）。
  // functions/ 由 Pages 另外編譯，不在這個目錄裡。
  build: {
    outDir: 'dist/client',
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 11000,
    // Docker volume 需要 polling 才能穩定偵測到檔案變更
    watch: {
      usePolling: true,
    },
    // 讓 host 瀏覽器可以連上 HMR
    hmr: {
      host: 'localhost',
      port: 11000,
      clientPort: 11000,
    },
    proxy: Object.fromEntries(API_PATHS.map((p) => [p, { target: API_TARGET }])),
  },
})
