import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

const alias = {
  '@': fileURLToPath(new URL('./src', import.meta.url)),
  '@functions': fileURLToPath(new URL('./functions', import.meta.url)),
  '@tests': fileURLToPath(new URL('./tests', import.meta.url)),
}

// 後端（Pages Functions）用 node 環境，前端（Vue）用 happy-dom 環境，兩邊各自一個 project。
export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'functions',
          environment: 'node',
          include: ['tests/functions/**/*.test.ts', 'tests/helpers/**/*.test.ts'],
          setupFiles: ['tests/setup.ts'],
          unstubGlobals: true,
        },
      },
      {
        plugins: [vue()],
        resolve: { alias },
        test: {
          name: 'src',
          environment: 'happy-dom',
          include: ['tests/src/**/*.test.ts'],
          setupFiles: ['tests/setup.ts'],
          unstubGlobals: true,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['functions/**/*.ts', 'src/**/*.{ts,vue}'],
      exclude: ['src/main.ts', 'functions/types.ts', '**/*.d.ts'],
      reporter: ['text', 'html'],
    },
  },
})
