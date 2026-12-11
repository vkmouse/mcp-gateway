import { beforeEach, describe, expect, it } from 'vitest'

import { onRequest } from '@functions/api/mcp'
import type { Env } from '@functions/types'
import { ACCESS_AUD, ACCESS_CERTS_URL, accessCerts, accessEnv, signAccessAssertion } from '@tests/helpers/access'
import { callRoute, makeEnv, url } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { signIn } from '@tests/helpers/oauthFlow'
import { freezeTime } from '@tests/helpers/time'
import { jsonResponse, stubBackends, toolsPage } from '@tests/helpers/backendStub'
import { mcpRequest } from '@tests/helpers/mcp'
import { seedBackend } from '@tests/helpers/seed'

// 認證只看 Cloudflare Access：憑證網址回公鑰，其餘請求視為打到後端。
function stubFetch(backend: Parameters<typeof stubBackends>[0] = () => jsonResponse({ jsonrpc: '2.0', id: 'x', result: {} })) {
  return stubBackends((sent, i) => (sent.url === ACCESS_CERTS_URL ? accessCerts() : backend(sent, i)))
}

describe('POST /api/mcp（Cloudflare Access Service Token，不走 OAuth）', () => {
  let db: TestDb

  const env = (overrides: Partial<Env> = {}) => makeEnv(db, { ...accessEnv, ...overrides })
  const call = (request: Request, e = env()) => callRoute(onRequest, request, e)
  const mcp = (headers: Record<string, string> = {}) => mcpRequest('server/discover', {}, headers, 1, '/api/mcp')
  const authed = async (headers: Record<string, string> = {}) =>
    mcp({ 'Cf-Access-Jwt-Assertion': await signAccessAssertion(), ...headers })

  beforeEach(async () => {
    db = await createTestDb()
    freezeTime()
    stubFetch()
  })

  describe('Access 驗證', () => {
    it('Service Token 通過 Access → 交給 MCP 協定處理，不需要 OAuth token', async () => {
      const res = await call(await authed())

      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ id: 1, result: { supportedVersions: ['2026-07-28'] } })
    })

    it('通過驗證會記下 Service Token 的使用時間', async () => {
      await call(await authed())

      const row = await db.prepare('SELECT client_key FROM client_usage').first<{ client_key: string }>()
      expect(row?.client_key).toMatch(/^service:./)
    })

    it('沒有 Cf-Access-Jwt-Assertion → 401，而且不帶 WWW-Authenticate（沒有 OAuth 可引導）', async () => {
      const res = await call(mcp())

      expect(res.status).toBe(401)
      expect(res.headers.get('WWW-Authenticate')).toBeNull()
      expect(await res.json()).toEqual({ error: 'unauthorized' })
    })

    it.each([
      ['aud 不對', () => signAccessAssertion(undefined, 'other-app')],
      ['issuer 不對', () => signAccessAssertion(undefined, ACCESS_AUD, 'https://evil.cloudflareaccess.com')],
      ['不是 Service Token（沒有 common_name）', () => signAccessAssertion({ email: 'a@b.c' })],
      ['亂填的字串', async () => 'not-a-jwt'],
    ])('%s → 401', async (_label, make) => {
      const res = await call(mcp({ 'Cf-Access-Jwt-Assertion': await make() }))
      expect(res.status).toBe(401)
    })

    it('OAuth 的 Bearer token 在這裡沒有用', async () => {
      const accessToken = (await signIn(db)).tokens.access_token
      const res = await call(mcp({ Authorization: `Bearer ${accessToken}` }))
      expect(res.status).toBe(401)
    })

    it('只靠 Client ID / Secret 標頭不算數：必須是 Access 簽發的 assertion（直連 *.pages.dev 時 Access 不在前面）', async () => {
      const res = await call(mcp({ 'CF-Access-Client-Id': 'id.access', 'CF-Access-Client-Secret': 'secret' }))
      expect(res.status).toBe(401)
    })
  })

  describe('設定', () => {
    it.each([
      ['ACCESS_TEAM_DOMAIN', { ACCESS_TEAM_DOMAIN: '' }],
      ['ACCESS_AUD', { ACCESS_AUD: '' }],
      ['BACKEND_TOKEN_KEY', { BACKEND_TOKEN_KEY: 'short' }],
    ])('%s 沒設好 → 500 server_misconfigured，不放行', async (_label, overrides) => {
      const res = await call(await authed(), env(overrides))

      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ error: 'server_misconfigured' })
    })
  })

  describe('Origin 檢查', () => {
    it('不被允許的 Origin → 403，即使 Access 驗證通過', async () => {
      const res = await call(await authed({ Origin: 'https://evil.example' }))

      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Origin not allowed' },
      })
    })

    it('沒有 Origin（本機腳本）或 loopback Origin 照常通過', async () => {
      expect((await call(await authed())).status).toBe(200)
      expect((await call(await authed({ Origin: 'http://localhost:3000' }))).status).toBe(200)
    })
  })

  it('通過驗證後，tools/list 與 tools/call 都能到後端（和 /mcp 同一套處理）', async () => {
    await seedBackend(db, 'github')
    stubFetch((sent) =>
      sent.headers.get('Mcp-Method') === 'tools/list'
        ? toolsPage([{ name: 'echo' }])
        : jsonResponse({ jsonrpc: '2.0', id: 2, result: { content: [] } }),
    )
    const auth = { 'Cf-Access-Jwt-Assertion': await signAccessAssertion() }

    const list: any = await (await call(mcpRequest('tools/list', {}, auth, 1, '/api/mcp'))).json()
    expect(list.result.tools).toEqual([{ name: 'github__echo' }])

    const callRes: any = await (
      await call(mcpRequest('tools/call', { name: 'github__echo' }, auth, 2, '/api/mcp'))
    ).json()
    expect(callRes.result).toEqual({ content: [] })
  })

  it.each(['GET', 'DELETE', 'PUT'])('%s 回 405，Allow: POST', async (method) => {
    const res = await call(new Request(url('/api/mcp'), { method }))
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('POST')
  })
})
