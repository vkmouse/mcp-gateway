import { vi } from 'vitest'

/** 固定測試用的「現在」（Unix 秒）。2026-12-07 00:00:00 UTC。 */
export const T0 = 1_796_601_600

/**
 * 只假造 Date，不動 setTimeout 等其他計時器，避免干擾 Promise 與串流。
 * 回傳 advance：把時間往後推幾秒。測試結束後由 setup.ts 還原成真實時間。
 */
export function freezeTime(unixSeconds: number = T0): { advance: (seconds: number) => void } {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(unixSeconds * 1000)
  return {
    advance(seconds) {
      vi.setSystemTime(Date.now() + seconds * 1000)
    },
  }
}
