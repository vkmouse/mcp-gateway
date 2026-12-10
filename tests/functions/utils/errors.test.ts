import { describe, expect, it } from 'vitest'

import { ConfigError, invalidGrant, OAuthError } from '@functions/utils/errors'

describe('OAuthError', () => {
  it('保留 code、desc，狀態碼預設 400，message 是兩者合併', () => {
    const e = new OAuthError('invalid_request', 'bad input')
    expect(e).toBeInstanceOf(Error)
    expect(e.code).toBe('invalid_request')
    expect(e.desc).toBe('bad input')
    expect(e.status).toBe(400)
    expect(e.message).toBe('invalid_request: bad input')
  })

  it('可指定狀態碼', () => {
    expect(new OAuthError('temporarily_unavailable', 'x', 503).status).toBe(503)
  })
})

describe('invalidGrant', () => {
  it('固定的 invalid_grant 錯誤，不透露是哪個條件不成立', () => {
    const e = invalidGrant()
    expect(e.code).toBe('invalid_grant')
    expect(e.desc).toBe('The grant is invalid, expired or already used')
    expect(e.status).toBe(400)
  })
})

describe('ConfigError', () => {
  it('是 Error 的子類別，路由才能區分「設定錯誤」與其他例外', () => {
    const e = new ConfigError('x')
    expect(e).toBeInstanceOf(Error)
    expect(e).toBeInstanceOf(ConfigError)
    expect(new Error('x')).not.toBeInstanceOf(ConfigError)
  })
})
