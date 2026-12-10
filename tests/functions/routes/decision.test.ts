import { beforeEach, describe, expect, it } from 'vitest'

import { onRequest } from '@functions/api/authorize/decision'
import { callRoute, ISSUER, jsonPost, makeEnv, url } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { REDIRECT_URI } from '@tests/helpers/oauth'
import { beginPending, newClient } from '@tests/helpers/oauthFlow'
import { freezeTime } from '@tests/helpers/time'

describe('POST /api/authorize/decision', () => {
  let db: TestDb
  let clientId: string

  beforeEach(async () => {
    db = await createTestDb()
    freezeTime()
    clientId = (await newClient(db)).client_id
  })

  const decide = (body: unknown, headers: Record<string, string> = {}, env = makeEnv(db)) =>
    callRoute(onRequest, jsonPost('/api/authorize/decision', body, headers), env)
  const pending = async (state?: string) => (await beginPending(db, clientId, { state })).requestId
  const redirectOf = async (res: Response) => new URL(((await res.json()) as { redirect: string }).redirect)

  describe('核准', () => {
    it('回 { status: "redirect" }，網址帶 code、state、iss', async () => {
      const rid = await pending('xyz')
      const res = await decide({ request_id: rid, approve: true })

      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      const body: any = await res.clone().json()
      expect(body.status).toBe('redirect')
      expect(body.redirect.startsWith(`${REDIRECT_URI}?`)).toBe(true)

      const loc = await redirectOf(res)
      expect([...loc.searchParams.keys()]).toEqual(['code', 'state', 'iss'])
      expect(loc.searchParams.get('code')).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(loc.searchParams.get('state')).toBe('xyz')
      expect(loc.searchParams.get('iss')).toBe(ISSUER)
    })

    it('沒有 state 時不帶 state，iss 仍然帶', async () => {
      const res = await decide({ request_id: await pending(), approve: true })
      expect([...(await redirectOf(res)).searchParams.keys()]).toEqual(['code', 'iss'])
    })

    it('state 會正確編碼', async () => {
      const res = await decide({ request_id: await pending('a b&c'), approve: true })
      expect(((await res.json()) as { redirect: string }).redirect).toContain('state=a%20b%26c')
    })

  })

  describe('拒絕', () => {
    it('回導向 client 的網址，帶 error=access_denied、state、iss', async () => {
      const res = await decide({ request_id: await pending('xyz'), approve: false })

      expect(res.status).toBe(200)
      const loc = await redirectOf(res)
      expect([...loc.searchParams.entries()]).toEqual([
        ['error', 'access_denied'],
        ['state', 'xyz'],
        ['iss', ISSUER],
      ])
    })

    it('沒有 state 時不帶 state', async () => {
      const res = await decide({ request_id: await pending(), approve: false })
      expect([...(await redirectOf(res)).searchParams.keys()]).toEqual(['error', 'iss'])
    })
  })

  it('請求不存在、已處理過或已過期 → 410 gone', async () => {
    expect((await decide({ request_id: 'nope', approve: false })).status).toBe(410)

    const rid = await pending()
    await decide({ request_id: rid, approve: false })
    const again = await decide({ request_id: rid, approve: false })
    expect(again.status).toBe(410)
    expect(await again.json()).toEqual({ status: 'gone' })
  })

  describe('同源與格式檢查', () => {
    it('Origin 是別的網站 → 403 forbidden（擋掉跨站表單）', async () => {
      const res = await decide({ request_id: 'x', approve: false }, { Origin: 'https://evil.example' })
      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({ error: 'forbidden' })
    })

    it('Origin 是自己，或沒有 Origin 都放行', async () => {
      const rid = await pending()
      expect((await decide({ request_id: rid, approve: false }, { Origin: ISSUER })).status).toBe(200)
      expect((await decide({ request_id: 'nope', approve: false })).status).toBe(410)
    })

    it('Content-Type 不是 JSON → 415', async () => {
      const res = await callRoute(
        onRequest,
        new Request(url('/api/authorize/decision'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'request_id=x&approve=true',
        }),
        makeEnv(db),
      )
      expect(res.status).toBe(415)
      expect(await res.json()).toEqual({ error: 'invalid_request' })
    })

    it.each([
      ['不是 JSON', 'not json'],
      ['JSON 不是物件', '[1]'],
      ['缺 request_id', '{"approve":true}'],
      ['request_id 不是字串', '{"request_id":1,"approve":true}'],
      ['缺 approve', '{"request_id":"x"}'],
      ['approve 不是布林', '{"request_id":"x","approve":"yes"}'],
    ])('body %s → 400 invalid_request', async (_label, raw) => {
      const res = await callRoute(
        onRequest,
        new Request(url('/api/authorize/decision'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: raw,
        }),
        makeEnv(db),
      )
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'invalid_request' })
    })

  })

  describe('設定錯誤', () => {
    it('PUBLIC_URL 不合法 → 500 server_misconfigured', async () => {
      const res = await decide({ request_id: 'x', approve: false }, {}, makeEnv(db, { PUBLIC_URL: 'http://gw.example.com' }))
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ error: 'server_misconfigured' })
    })

  })

  it('GET 回 405，Allow: POST', async () => {
    const res = await callRoute(onRequest, new Request(url('/api/authorize/decision')), makeEnv(db))
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('POST')
  })
})
