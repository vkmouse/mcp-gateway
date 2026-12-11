import { beforeEach, describe, expect, it } from 'vitest'

import { onRequest } from '@functions/mcp'
import { ACCESS_TTL } from '@functions/utils/constants'
import { callRoute, ISSUER, makeEnv, url } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { signIn } from '@tests/helpers/oauthFlow'
import { freezeTime } from '@tests/helpers/time'
import { jsonResponse, stubBackends, toolsPage } from '@tests/helpers/backendStub'
import { mcpRequest } from '@tests/helpers/mcp'
import { seedBackend } from '@tests/helpers/seed'

const METADATA = `${ISSUER}/.well-known/oauth-protected-resource/mcp`

describe('POST /mcp', () => {
  let db: TestDb
  let clock: ReturnType<typeof freezeTime>
  let accessToken: string

  const call = (request: Request, env = makeEnv(db)) => callRoute(onRequest, request, env)
  const mcp = (headers: Record<string, string> = {}) => mcpRequest('server/discover', {}, headers)
  const authed = (headers: Record<string, string> = {}) => mcp({ Authorization: `Bearer ${accessToken}`, ...headers })

  beforeEach(async () => {
    db = await createTestDb()
    clock = freezeTime()
    accessToken = (await signIn(db)).tokens.access_token
  })

  describe('Bearer 驗證', () => {
    it('沒帶 token → 401，WWW-Authenticate 指向 protected resource metadata', async () => {
      const res = await call(mcp())

      expect(res.status).toBe(401)
      expect(res.headers.get('WWW-Authenticate')).toBe(`Bearer resource_metadata="${METADATA}"`)
      expect(await res.json()).toEqual({ error: 'unauthorized' })
    })

    it.each([
      ['亂填的 token', () => 'garbage'],
      ['refresh token（不能當 access token）', () => 'REFRESH'],
    ])('%s → 401 invalid_token', async (_label, pick) => {
      const token = pick() === 'REFRESH' ? (await signIn(db)).tokens.refresh_token : 'garbage'
      const res = await call(mcp({ Authorization: `Bearer ${token}` }))

      expect(res.status).toBe(401)
      expect(res.headers.get('WWW-Authenticate')).toBe(`Bearer error="invalid_token", resource_metadata="${METADATA}"`)
    })

    it('token 過期 → 401 invalid_token', async () => {
      clock.advance(ACCESS_TTL)
      const res = await call(authed())
      expect(res.status).toBe(401)
      expect(res.headers.get('WWW-Authenticate')).toContain('invalid_token')
    })

    it('有效 token 會記下這個前端的使用時間；無效的不記', async () => {
      const count = () => db.prepare('SELECT COUNT(*) AS n FROM client_usage').first('n')

      await call(mcp({ Authorization: 'Bearer garbage' }))
      expect(await count()).toBe(0)

      await call(authed())
      expect(await count()).toBe(1)
    })

    it('有效 token → 交給 MCP 協定處理', async () => {
      const res = await call(authed())
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ id: 1, result: { supportedVersions: ['2026-07-28'] } })
    })

    it('不是 Bearer 的 Authorization 標頭視為沒帶 token', async () => {
      const res = await call(mcp({ Authorization: `Basic ${accessToken}` }))
      expect(res.headers.get('WWW-Authenticate')).toBe(`Bearer resource_metadata="${METADATA}"`)
    })
  })

  describe('Origin 檢查（在驗證 token 之前）', () => {
    it('不被允許的 Origin → 403，即使沒帶 token', async () => {
      const res = await call(mcp({ Origin: 'https://evil.example' }))

      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Origin not allowed' },
      })
    })

    it.each(['https://claude.ai', 'https://chatgpt.com', 'http://localhost:3000', ISSUER])(
      '允許的 Origin %s 照常通過',
      async (origin) => {
        expect((await call(authed({ Origin: origin }))).status).toBe(200)
      },
    )

    it('沒有 Origin（非瀏覽器的 client）照常通過', async () => {
      expect((await call(authed())).status).toBe(200)
    })
  })

  it('設定有誤（BACKEND_TOKEN_KEY 太短）→ 500 server_misconfigured，連 401 都還沒輪到', async () => {
    const res = await call(mcp(), makeEnv(db, { BACKEND_TOKEN_KEY: 'short' }))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'server_misconfigured' })
  })

  it('通過閘門後，tools/list 與 tools/call 都能到後端', async () => {
    await seedBackend(db, 'github')
    stubBackends((sent) =>
      sent.headers.get('Mcp-Method') === 'tools/list'
        ? toolsPage([{ name: 'echo' }])
        : jsonResponse({ jsonrpc: '2.0', id: 2, result: { content: [] } }),
    )
    const auth = { Authorization: `Bearer ${accessToken}` }

    const list: any = await (await call(mcpRequest('tools/list', {}, auth))).json()
    expect(list.result.tools).toEqual([{ name: 'github__echo' }])

    const callRes: any = await (await call(mcpRequest('tools/call', { name: 'github__echo' }, auth, 2))).json()
    expect(callRes.result).toEqual({ content: [] })
  })

  it.each(['GET', 'DELETE', 'PUT'])('%s 回 405，Allow: POST', async (method) => {
    const res = await call(new Request(url('/mcp'), { method }))
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('POST')
  })
})
