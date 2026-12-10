import { describe, expect, it } from 'vitest'

import { getIssuer, loadConfig, MIN_BACKEND_TOKEN_KEY } from '@functions/utils/config'
import { ConfigError } from '@functions/utils/errors'
import type { Env } from '@functions/types'
import { BACKEND_TOKEN_KEY, makeEnv } from '@tests/helpers/context'

const db = {} as D1Database
const request = new Request('https://gateway.test/some/path?x=1')
const env = (overrides: Partial<Env> = {}): Env => makeEnv(db, overrides)

describe('getIssuer', () => {
  it('沒設定 PUBLIC_URL 就用請求的 origin', () => {
    expect(getIssuer(env(), request)).toBe('https://gateway.test')
  })

  it('PUBLIC_URL 只有空白也視為沒設定', () => {
    expect(getIssuer(env({ PUBLIC_URL: '   ' }), request)).toBe('https://gateway.test')
  })

  it('PUBLIC_URL 優先於請求的 origin，並去掉結尾的斜線', () => {
    expect(getIssuer(env({ PUBLIC_URL: 'https://gw.example.com//' }), request)).toBe('https://gw.example.com')
  })

  it('保留非預設埠', () => {
    expect(getIssuer(env({ PUBLIC_URL: 'https://gw.example.com:8443' }), request)).toBe('https://gw.example.com:8443')
  })

  it('本機 loopback 可以用 http', () => {
    expect(getIssuer(env({ PUBLIC_URL: 'http://localhost:11001' }), request)).toBe('http://localhost:11001')
    expect(getIssuer(env({ PUBLIC_URL: 'http://127.0.0.1:11001' }), request)).toBe('http://127.0.0.1:11001')
  })

  it('非 loopback 的 http 要丟 ConfigError', () => {
    expect(() => getIssuer(env({ PUBLIC_URL: 'http://gw.example.com' }), request)).toThrow(ConfigError)
  })

  it('不是網址要丟 ConfigError', () => {
    expect(() => getIssuer(env({ PUBLIC_URL: 'not a url' }), request)).toThrow(/不合法/)
  })

  it.each(['https://gw.example.com/path', 'https://gw.example.com/?q=1', 'https://gw.example.com/#frag'])(
    'PUBLIC_URL %s 帶了路徑、query 或 #，要丟 ConfigError',
    (publicUrl) => {
      expect(() => getIssuer(env({ PUBLIC_URL: publicUrl }), request)).toThrow(ConfigError)
    },
  )
})

describe('loadConfig', () => {
  it('完整設定時回傳整理好的內容，並帶入預設值', () => {
    expect(loadConfig(env(), request)).toEqual({
      issuer: 'https://gateway.test',
      backendTokenKey: BACKEND_TOKEN_KEY,
      toolsFreshMs: 300_000,
      backendTimeoutMs: 300_000,
    })
  })

  it('前後的空白會被去掉', () => {
    expect(loadConfig(env({ BACKEND_TOKEN_KEY: `  ${BACKEND_TOKEN_KEY}\n` }), request).backendTokenKey).toBe(BACKEND_TOKEN_KEY)
  })

  it('不再需要舊版的 ADMIN_SECRET、UPSTREAM_URL、UPSTREAM_TOKEN', () => {
    expect(() => loadConfig(makeEnv(db), request)).not.toThrow()
  })

  describe('BACKEND_TOKEN_KEY', () => {
    it(`至少 ${MIN_BACKEND_TOKEN_KEY} 個字元`, () => {
      expect(() => loadConfig(env({ BACKEND_TOKEN_KEY: 'a'.repeat(MIN_BACKEND_TOKEN_KEY - 1) }), request)).toThrow(
        /BACKEND_TOKEN_KEY/,
      )
      expect(loadConfig(env({ BACKEND_TOKEN_KEY: 'a'.repeat(MIN_BACKEND_TOKEN_KEY) }), request).backendTokenKey).toHaveLength(
        MIN_BACKEND_TOKEN_KEY,
      )
    })

    it('沒設定就丟 ConfigError', () => {
      expect(() => loadConfig(env({ BACKEND_TOKEN_KEY: undefined as unknown as string }), request)).toThrow(ConfigError)
    })

    it('只有空白不算數', () => {
      expect(() => loadConfig(env({ BACKEND_TOKEN_KEY: ' '.repeat(40) }), request)).toThrow(ConfigError)
    })
  })

  describe.each([
    ['TOOLS_CACHE_FRESH_MS', 'toolsFreshMs'],
    ['BACKEND_TIMEOUT_MS', 'backendTimeoutMs'],
  ] as const)('%s', (name, key) => {
    const withValue = (v: string | undefined) => loadConfig(env({ [name]: v }), request)[key]

    it('沒設定或空字串時用預設值 300000', () => {
      expect(withValue(undefined)).toBe(300_000)
      expect(withValue('')).toBe(300_000)
      expect(withValue('  ')).toBe(300_000)
    })

    it('接受非負整數（0 也可以）', () => {
      expect(withValue('1000')).toBe(1000)
      expect(withValue('0')).toBe(0)
    })

    it.each(['-1', '1.5', 'abc'])('%s 不是非負整數，要丟 ConfigError', (v) => {
      expect(() => withValue(v)).toThrow(new RegExp(name))
    })
  })

  it('PUBLIC_URL 有問題時，loadConfig 也會丟 ConfigError', () => {
    expect(() => loadConfig(env({ PUBLIC_URL: 'http://gw.example.com' }), request)).toThrow(ConfigError)
  })
})
