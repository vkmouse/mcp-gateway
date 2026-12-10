import { describe, expect, it, vi } from 'vitest'

import { onRequest as login } from '@functions/api/auth/login'
import { onRequest as refresh } from '@functions/api/auth/refresh'
import { onRequest as guard } from '@functions/api/_middleware'
import type { Env } from '@functions/types'
import { APP_ACCESS_TTL, signAppToken } from '@functions/utils/jwt'
import { ACCESS_AUD, accessCerts, accessEnv, signAccessAssertion } from '@tests/helpers/access'
import { callRoute, makeEnv, url } from '@tests/helpers/context'
import { freezeTime } from '@tests/helpers/time'

const env = (overrides: Partial<Env> = {}) => makeEnv({} as D1Database, { ...accessEnv, ...overrides })

/** 模擬 Cloudflare Access 簽的 assertion，並讓憑證網址回傳對應的公鑰。 */
async function assertion(claims?: Record<string, unknown>, aud?: string, iss?: string) {
  vi.stubGlobal('fetch', vi.fn(async () => accessCerts()))
  return signAccessAssertion(claims, aud, iss)
}

const loginWith = (value: string | null, e = env()) =>
  callRoute(login, new Request(url('/api/auth/login'), { headers: value ? { 'Cf-Access-Jwt-Assertion': value } : {} }), e)

const cookie = (res: Response, name: string) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))!
const pair = (setCookie: string) => setCookie.split(';')[0]!

const guarded = (cookieHeader: string | null, e = env(), path = '/api/authorize/pending') =>
  callRoute(guard, new Request(url(path), { headers: cookieHeader ? { Cookie: cookieHeader } : {} }), e)

const refreshWith = (cookieHeader: string) =>
  callRoute(refresh, new Request(url('/api/auth/refresh'), { method: 'POST', headers: { Cookie: cookieHeader } }), env())

describe('GET /api/auth/login', () => {
  it('assertion 正確：發兩個 HttpOnly、Secure、SameSite=Strict 的 cookie', async () => {
    const res = await loginWith(await assertion())

    expect(res.status).toBe(200)
    for (const name of ['access_token', 'refresh_token']) {
      expect(cookie(res, name)).toContain('; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=')
    }
    expect((await guarded(pair(cookie(res, 'access_token')))).status).toBe(200)
  })

  it('沒有 assertion → 401', async () => {
    expect((await loginWith(null)).status).toBe(401)
  })

  it.each([
    ['aud 不對', () => assertion(undefined, 'other-app')],
    ['issuer 不對', () => assertion(undefined, ACCESS_AUD, 'https://evil.cloudflareaccess.com')],
    ['不是 Service Token（沒有 common_name）', () => assertion({ email: 'a@b.c' })],
    ['亂填的字串', async () => 'not-a-jwt'],
  ])('%s → 401，不發 cookie', async (_label, make) => {
    const res = await loginWith(await make())
    expect(res.status).toBe(401)
    expect(res.headers.getSetCookie()).toEqual([])
  })

  it.each([
    ['ACCESS_TEAM_DOMAIN', { ACCESS_TEAM_DOMAIN: '' }],
    ['ACCESS_AUD', { ACCESS_AUD: '' }],
    ['APP_JWT_SECRET', { APP_JWT_SECRET: 'short' }],
  ])('%s 沒設好 → 500 server_misconfigured', async (_label, overrides) => {
    const res = await loginWith(await assertion(), env(overrides))
    expect(res.status).toBe(500)
  })
})

describe('/api/* 的登入檢查（api/_middleware.ts）', () => {
  it('沒有 cookie、亂填、用別把金鑰簽的 → 401 login_required', async () => {
    const forged = await signAppToken(env({ APP_JWT_SECRET: 'x'.repeat(40) }), 's', 'access')
    for (const c of [null, 'access_token=junk', `access_token=${forged}`]) {
      const res = await guarded(c)
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: 'login_required' })
    }
  })

  it('refresh token 不能當 access token 用', async () => {
    const token = await signAppToken(env(), 's', 'refresh')
    expect((await guarded(`access_token=${token}`)).status).toBe(401)
  })

  it('APP_JWT_SECRET 沒設好 → 500，不放行', async () => {
    expect((await guarded('access_token=junk', env({ APP_JWT_SECRET: '' }))).status).toBe(500)
  })

  it.each(['/api/authorize/pending', '/api/authorize/decision', '/api/upstream/status', '/api/initdb', '/api/not-exist', '/api/auth', '/api/auth/login/x'])(
    '%s 沒有 cookie → 401（只有放行名單內的路徑不檢查）',
    async (path) => {
      const res = await guarded(null, env(), path)
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: 'login_required' })
    },
  )

  it.each(['/api/initdb', '/api/not-exist'])('%s 有有效的 access_token → 放行', async (path) => {
    const token = await signAppToken(env(), 's', 'access')
    expect(await (await guarded(`access_token=${token}`, env(), path)).text()).toBe('next')
  })

  it.each(['/api/auth/login', '/api/auth/refresh', '/api/mcp', '/api/mcp/'])(
    '%s 在放行名單內：不檢查 cookie，連 APP_JWT_SECRET 沒設都照放行',
    async (path) => {
      expect(await (await guarded(null, env({ APP_JWT_SECRET: '' }), path)).text()).toBe('next')
    },
  )
})

describe('POST /api/auth/refresh', () => {
  it('access token 過期後，用 refresh token 換到可用的新 token', async () => {
    const clock = freezeTime()
    const res = await loginWith(await assertion())
    const oldAccess = pair(cookie(res, 'access_token'))
    clock.advance(APP_ACCESS_TTL + 1)
    expect((await guarded(oldAccess)).status).toBe(401)

    const renewed = await refreshWith(pair(cookie(res, 'refresh_token')))

    expect(renewed.status).toBe(200)
    expect((await guarded(pair(cookie(renewed, 'access_token')))).status).toBe(200)
  })

  it('沒有 refresh token，或拿 access token 來換 → 401', async () => {
    expect((await refreshWith('')).status).toBe(401)
    expect((await refreshWith(`refresh_token=${await signAppToken(env(), 's', 'access')}`)).status).toBe(401)
  })
})
