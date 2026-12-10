import { afterEach, beforeEach, vi } from 'vitest'

// 服務層會用 console.log / console.error 記錄事件，測試時一律靜音；
// 需要驗證記錄內容的測試，自己再 vi.spyOn 即可。
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})
