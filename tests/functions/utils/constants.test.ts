import { describe, expect, it } from 'vitest'

import { now } from '@functions/utils/constants'
import { freezeTime, T0 } from '@tests/helpers/time'

describe('now', () => {
  it('回傳 Unix 秒', () => {
    freezeTime(T0)
    expect(now()).toBe(T0)
  })

  it('毫秒部分無條件捨去', () => {
    freezeTime(T0)
    freezeTime(T0 + 0.999)
    expect(now()).toBe(T0)
  })
})
