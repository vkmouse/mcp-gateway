import { describe, expect, it } from 'vitest'

import { originAllowed } from '@functions/utils/origin'

const ISSUER = 'https://gateway.test'

describe('originAllowed', () => {
  it('本服務自己的 origin 放行', () => {
    expect(originAllowed(ISSUER, ISSUER)).toBe(true)
  })

  it.each(['https://claude.ai', 'https://claude.com', 'https://chatgpt.com'])(
    '已知的 connector 平台 %s 放行',
    (origin) => {
      expect(originAllowed(origin, ISSUER)).toBe(true)
    },
  )

  it.each(['http://localhost:3000', 'http://127.0.0.1:8080', 'http://[::1]:1234'])(
    '本機 loopback %s 放行',
    (origin) => {
      expect(originAllowed(origin, ISSUER)).toBe(true)
    },
  )

  it('https 的 localhost 不放行', () => {
    expect(originAllowed('https://localhost', ISSUER)).toBe(false)
  })

  it('其他網站不放行', () => {
    expect(originAllowed('https://evil.example', ISSUER)).toBe(false)
    expect(originAllowed('https://claude.ai.evil.example', ISSUER)).toBe(false)
  })

  it('不是網址的值（含字串 "null"）不放行', () => {
    expect(originAllowed('null', ISSUER)).toBe(false)
    expect(originAllowed('not a url', ISSUER)).toBe(false)
  })
})
