import { beforeEach, describe, expect, it } from 'vitest'

import { onRequest } from '@functions/register'
import { MAX_CLIENTS } from '@functions/utils/constants'
import { callRoute, jsonPost, makeEnv, url } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { freezeTime, T0 } from '@tests/helpers/time'

const CLAUDE = 'https://claude.ai/api/mcp/auth_callback'

describe('POST /register', () => {
  let db: TestDb
  const call = (request: Request) => callRoute(onRequest, request, makeEnv(db))

  beforeEach(async () => {
    db = await createTestDb()
    freezeTime()
  })

  it('註冊成功：201，回傳 public client 的註冊結果', async () => {
    const res = await call(jsonPost('/register', { redirect_uris: [CLAUDE], client_name: 'Claude' }))

    expect(res.status).toBe(201)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({
      client_id: expect.any(String),
      client_id_issued_at: T0,
      client_name: 'Claude',
      redirect_uris: [CLAUDE],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    })
  })

  it('註冊的內容真的寫進資料庫', async () => {
    const body: any = await (await call(jsonPost('/register', { redirect_uris: [CLAUDE] }))).json()
    expect(await db.prepare('SELECT client_id FROM oauth_clients').first('client_id')).toBe(body.client_id)
  })

  it.each([
    ['不是 JSON', 'not json'],
    ['JSON 但不是物件', '[1]'],
  ])('body %s → 400 invalid_client_metadata', async (_label, raw) => {
    const res = await call(new Request(url('/register'), { method: 'POST', body: raw }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'invalid_client_metadata' })
  })

  it('body 超過 16 KB → 400 invalid_client_metadata', async () => {
    const res = await call(jsonPost('/register', { redirect_uris: [CLAUDE], client_name: 'x'.repeat(17 * 1024) }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'invalid_client_metadata' })
  })

  it('redirect_uri 不被允許 → 400 invalid_redirect_uri，錯誤格式符合 RFC 7591', async () => {
    const res = await call(jsonPost('/register', { redirect_uris: ['https://evil.example/cb'] }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: 'invalid_redirect_uri',
      error_description: 'redirect_uri is not allowed by this server',
    })
  })

  it('client 名額滿且無法回收 → 503', async () => {
    const insert = db.sqlite.prepare('INSERT INTO oauth_clients VALUES (?, ?, ?, ?)')
    const refresh = db.sqlite.prepare('INSERT INTO oauth_refresh_tokens VALUES (?, ?, ?, ?, ?, ?, NULL)')
    for (let i = 0; i < MAX_CLIENTS; i++) {
      insert.run(`c${i}`, 'n', '[]', i)
      refresh.run(`r${i}`, `c${i}`, 'f', T0, T0 + 1000, T0 + 2000)
    }

    const res = await call(jsonPost('/register', { redirect_uris: [CLAUDE] }))
    expect(res.status).toBe(503)
    expect(await res.json()).toMatchObject({ error: 'temporarily_unavailable' })
  })

  it('GET 回 405，Allow: POST', async () => {
    const res = await call(new Request(url('/register')))
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('POST')
  })
})
