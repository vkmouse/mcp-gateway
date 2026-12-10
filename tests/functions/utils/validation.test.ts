import { describe, expect, it } from 'vitest'

import { isRecord } from '@functions/utils/validation'

describe('isRecord', () => {
  it('一般物件為 true', () => {
    expect(isRecord({})).toBe(true)
    expect(isRecord({ a: 1 })).toBe(true)
  })

  it.each([null, undefined, [], [1], 'str', 1, true])('%s 為 false', (v) => {
    expect(isRecord(v)).toBe(false)
  })
})
