import { beforeEach, describe, expect, it } from 'vitest'

import { onRequest } from '@functions/authorize'
import { MAX_PENDING } from '@functions/utils/constants'
import { callRoute, ISSUER, makeEnv, url } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { makePkce, REDIRECT_URI } from '@tests/helpers/oauth'
import { newClient } from '@tests/helpers/oauthFlow'
import { freezeTime, T0 } from '@tests/helpers/time'

describe('GET /authorize', () => {
  let db: TestDb
  let clientId: string
  let challenge: string

  beforeEach(async () => {
    db = await createTestDb()
    freezeTime()
    clientId = (await newClient(db)).client_id
    challenge = makePkce().challenge
  })

  /** 組 /authorize 的網址；overrides 的值為 undefined 代表不帶該參數。 */
  function authorizeUrl(overrides: Record<string, string | undefined> = {}): string {
    const params: Record<string, string | undefined> = {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'xyz',
      ...overrides,
    }
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, v)
    return url(`/authorize?${q}`)
  }

  const call = (u: string, env = makeEnv(db)) => callRoute(onRequest, new Request(u), env)
  const location = (res: Response) => new URL(res.headers.get('Location')!)

  describe('驗證通過', () => {
    it('建立待核准請求，302 到核准頁並帶 rid', async () => {
      const res = await call(authorizeUrl())

      expect(res.status).toBe(302)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      const loc = location(res)
      expect(loc.origin + loc.pathname).toBe(`${ISSUER}/approve`)
      const rid = loc.searchParams.get('rid')!
      expect(rid).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(await db.prepare('SELECT client_id FROM oauth_pending WHERE request_id = ?').bind(rid).first('client_id')).toBe(
        clientId,
      )
    })

    it('核准頁的位置以 PUBLIC_URL 為準', async () => {
      const res = await call(authorizeUrl(), makeEnv(db, { PUBLIC_URL: 'https://gw.example.com' }))
      expect(location(res).origin).toBe('https://gw.example.com')
    })

    it('不認得的參數直接忽略', async () => {
      const res = await call(authorizeUrl({ foo: 'bar' }))
      expect(location(res).pathname).toBe('/approve')
      expect(location(res).searchParams.has('rid')).toBe(true)
    })
  })

  describe('client_id 或 redirect_uri 不可信：導到核准頁顯示錯誤，絕不導回 client', () => {
    it.each([
      ['client_id 不存在', { client_id: 'ghost' }, 'unknown_client'],
      ['沒帶 client_id', { client_id: undefined }, 'unknown_client'],
      ['redirect_uri 不是註冊過的', { redirect_uri: 'http://127.0.0.1:1/other' }, 'bad_redirect'],
      ['沒帶 redirect_uri', { redirect_uri: undefined }, 'bad_redirect'],
      ['state 太長', { state: 'x'.repeat(1025) }, 'state_too_long'],
    ])('%s → /approve?error=%s', async (_label, overrides, code) => {
      const res = await call(authorizeUrl(overrides))

      expect(res.status).toBe(302)
      const loc = location(res)
      expect(loc.origin + loc.pathname).toBe(`${ISSUER}/approve`)
      expect(loc.searchParams.get('error')).toBe(code)
      expect(loc.searchParams.has('rid')).toBe(false)
    })

    it('待核准請求太多 → /approve?error=too_many_pending', async () => {
      const insert = db.sqlite.prepare('INSERT INTO oauth_pending VALUES (?, ?, ?, NULL, ?, ?)')
      for (let i = 0; i < MAX_PENDING; i++) insert.run(`p${i}`, clientId, REDIRECT_URI, challenge, T0 + 100)

      expect(location(await call(authorizeUrl())).searchParams.get('error')).toBe('too_many_pending')
    })
  })

  describe('redirect_uri 可信、其他參數有問題：錯誤導回 client', () => {
    it('依序帶 error、error_description、state、iss（RFC 6749 / RFC 9207）', async () => {
      const res = await call(authorizeUrl({ response_type: 'token' }))

      expect(res.status).toBe(302)
      const loc = res.headers.get('Location')!
      expect(loc.startsWith(`${REDIRECT_URI}?`)).toBe(true)
      expect([...location(res).searchParams.entries()]).toEqual([
        ['error', 'unsupported_response_type'],
        ['error_description', 'Only response_type=code is supported'],
        ['state', 'xyz'],
        ['iss', ISSUER],
      ])
    })

    it('沒帶 state 時不會有 state 參數，iss 仍然會帶', async () => {
      const res = await call(authorizeUrl({ response_type: 'token', state: undefined }))
      expect([...location(res).searchParams.keys()]).toEqual(['error', 'error_description', 'iss'])
    })

    it('參數值會百分比編碼（空白是 %20，不是 +）', async () => {
      const res = await call(authorizeUrl({ response_type: 'token', state: 'a b&c' }))
      const loc = res.headers.get('Location')!
      expect(loc).toContain('state=a%20b%26c')
      expect(loc).toContain('error_description=Only%20response_type%3Dcode%20is%20supported')
    })

    it.each([
      ['code_challenge_method 不是 S256', { code_challenge_method: 'plain' }, 'invalid_request'],
      ['沒有 code_challenge', { code_challenge: undefined }, 'invalid_request'],
      ['resource 不是本服務', { resource: 'https://other.example' }, 'invalid_target'],
    ])('%s → error=%s', async (_label, overrides, error) => {
      expect(location(await call(authorizeUrl(overrides))).searchParams.get('error')).toBe(error)
    })

    it('不會因此留下待核准請求', async () => {
      await call(authorizeUrl({ response_type: 'token' }))
      expect(await db.prepare('SELECT COUNT(*) AS n FROM oauth_pending').first('n')).toBe(0)
    })
  })

  it('PUBLIC_URL 設定錯誤 → 500 server_misconfigured', async () => {
    const res = await call(authorizeUrl(), makeEnv(db, { PUBLIC_URL: 'http://gw.example.com' }))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'server_misconfigured' })
  })

  it('POST 回 405，Allow: GET', async () => {
    const res = await callRoute(onRequest, new Request(authorizeUrl(), { method: 'POST' }), makeEnv(db))
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('GET')
  })
})
