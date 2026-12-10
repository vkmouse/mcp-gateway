import { beforeEach, describe, expect, it } from 'vitest'

import { onRequest } from '@functions/token'
import { ACCESS_TTL } from '@functions/utils/constants'
import { callRoute, formPost, ISSUER, makeEnv, url } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { REDIRECT_URI } from '@tests/helpers/oauth'
import { authorizeClient, newClient, signIn } from '@tests/helpers/oauthFlow'
import { freezeTime } from '@tests/helpers/time'

describe('POST /token', () => {
  let db: TestDb
  const call = (request: Request, env = makeEnv(db)) => callRoute(onRequest, request, env)

  beforeEach(async () => {
    db = await createTestDb()
    freezeTime()
  })

  async function codeRequest(extra: Record<string, string> = {}) {
    const client = await newClient(db)
    const { code, verifier } = await authorizeClient(db, client.client_id)
    return formPost('/token', {
      grant_type: 'authorization_code',
      client_id: client.client_id,
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
      ...extra,
    })
  }

  describe('authorization_code', () => {
    it('成功：200，回 Bearer token（不可快取）', async () => {
      const res = await call(await codeRequest())

      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(res.headers.get('Pragma')).toBe('no-cache')
      expect(await res.json()).toEqual({
        access_token: expect.any(String),
        refresh_token: expect.any(String),
        expires_in: ACCESS_TTL,
        token_type: 'Bearer',
      })
    })

    it('Content-Type 不分大小寫、可帶 charset', async () => {
      const original = await codeRequest()
      const request = new Request(original.url, {
        method: 'POST',
        headers: { 'Content-Type': 'Application/X-WWW-Form-Urlencoded; charset=UTF-8' },
        body: await original.text(),
      })
      expect((await call(request)).status).toBe(200)
    })

    it('授權碼無效 → 400 invalid_grant', async () => {
      const client = await newClient(db)
      const res = await call(
        formPost('/token', {
          grant_type: 'authorization_code',
          client_id: client.client_id,
          code: 'nope',
          redirect_uri: REDIRECT_URI,
          code_verifier: 'v'.repeat(43),
        }),
      )
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ error: 'invalid_grant' })
    })

    it('缺少必填欄位 → 400 invalid_request', async () => {
      const res = await call(formPost('/token', { grant_type: 'authorization_code', client_id: 'c' }))
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ error: 'invalid_request', error_description: 'Missing parameter: code' })
    })
  })

  describe('refresh_token', () => {
    it('成功：換到新的一組 token', async () => {
      const { client, tokens } = await signIn(db)
      const res = await call(
        formPost('/token', { grant_type: 'refresh_token', client_id: client.client_id, refresh_token: tokens.refresh_token }),
      )

      expect(res.status).toBe(200)
      const body: any = await res.json()
      expect(body.token_type).toBe('Bearer')
      expect(body.refresh_token).not.toBe(tokens.refresh_token)
    })

    it('refresh token 無效 → 400 invalid_grant', async () => {
      const { client } = await signIn(db)
      const res = await call(
        formPost('/token', { grant_type: 'refresh_token', client_id: client.client_id, refresh_token: 'nope' }),
      )
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ error: 'invalid_grant' })
    })
  })

  it('不支援的 grant_type → 400 unsupported_grant_type', async () => {
    const res = await call(formPost('/token', { grant_type: 'password' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'unsupported_grant_type' })
  })

  describe('請求格式', () => {
    it.each([
      ['JSON', 'application/json'],
      ['沒有 Content-Type', undefined],
    ])('%s → 400 invalid_request', async (_label, type) => {
      const res = await call(
        new Request(url('/token'), {
          method: 'POST',
          headers: type ? { 'Content-Type': type } : {},
          body: 'grant_type=refresh_token',
        }),
      )
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({
        error: 'invalid_request',
        error_description: 'Content-Type must be application/x-www-form-urlencoded',
      })
    })

    it('body 超過 16 KB → 400 invalid_request', async () => {
      const res = await call(formPost('/token', { grant_type: 'refresh_token', junk: 'x'.repeat(17 * 1024) }))
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ error: 'invalid_request', error_description: 'Request body too large' })
    })

    it('欄位重複 → 400 invalid_request', async () => {
      const res = await call(
        new Request(url('/token'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'grant_type=refresh_token&client_id=a&client_id=b&refresh_token=x',
        }),
      )
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ error: 'invalid_request' })
    })
  })

  describe('resource（RFC 8707）', () => {
    it('指向本服務時通過', async () => {
      const res = await call(await codeRequest({ resource: `${ISSUER}/mcp` }))
      expect(res.status).toBe(200)
    })

    it('指向別的資源 → 400 invalid_target', async () => {
      const res = await call(await codeRequest({ resource: 'https://other.example' }))
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ error: 'invalid_target' })
    })

    it('PUBLIC_URL 設定錯誤：沒帶 resource 的請求照常處理', async () => {
      const res = await call(await codeRequest(), makeEnv(db, { PUBLIC_URL: 'http://gw.example.com' }))
      expect(res.status).toBe(200)
    })

    it('PUBLIC_URL 設定錯誤：帶了 resource 才會回 500 server_misconfigured', async () => {
      const res = await call(await codeRequest({ resource: ISSUER }), makeEnv(db, { PUBLIC_URL: 'http://gw.example.com' }))
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ error: 'server_misconfigured' })
    })
  })

  it('GET 回 405，Allow: POST', async () => {
    const res = await call(new Request(url('/token')))
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('POST')
  })
})
