import { describe, expect, it } from 'vitest'

import { checkedAtText, hostOf, shortDateTime } from '@/utils/format'

// 用當地時間建立，測試才不受執行環境的時區影響
const at = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0) => Math.floor(new Date(y, mo - 1, d, h, mi, s).getTime() / 1000)
const NOW = new Date(2026, 11, 11, 15, 0, 0)

describe('shortDateTime', () => {
  it('今天：只顯示「今天 時:分」', () => {
    expect(shortDateTime(at(2026, 12, 11, 14, 2), NOW)).toBe('今天 14:02')
    expect(shortDateTime(at(2026, 12, 11, 0, 5), NOW)).toBe('今天 00:05')
  })

  it('今年的其他日子：月/日 時:分', () => {
    expect(shortDateTime(at(2026, 12, 10, 23, 59), NOW)).toBe('12/10 23:59')
    expect(shortDateTime(at(2026, 3, 4, 9, 7), NOW)).toBe('3/04 09:07')
  })

  it('更早的年份：年/月/日', () => {
    expect(shortDateTime(at(2025, 12, 11, 14, 2), NOW)).toBe('2025/12/11')
  })

  it('去年同月同日不會被當成今天', () => {
    expect(shortDateTime(at(2025, 12, 11, 14, 2), NOW)).not.toContain('今天')
  })
})

describe('checkedAtText', () => {
  it('當地時間，24 小時制', () => {
    expect(checkedAtText(at(2026, 12, 11, 14, 2, 11))).toBe('14:02:11')
    expect(checkedAtText(at(2026, 12, 11, 0, 0, 0))).toBe('00:00:00')
  })
})

describe('hostOf', () => {
  it('取出主機；不是網址就原樣回傳', () => {
    expect(hostOf('https://adapter.example.com/mcp/github')).toBe('adapter.example.com')
    expect(hostOf('not a url')).toBe('not a url')
  })
})
