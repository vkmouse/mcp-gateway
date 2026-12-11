import { beforeEach, describe, expect, it } from 'vitest'

import { onRequest as middleware } from '@functions/api/_middleware'
import { onRequest as itemRoute } from '@functions/api/clients/[id]'
import { decide } from '@functions/services/oauthAuthorizationService'
import { getClient, listClients } from '@functions/services/oauthClientService'
import { exchangeCode, refresh, verifyAccessToken } from '@functions/services/oauthTokenService'
import { ISSUER, makeContext, makeEnv, url } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { REDIRECT_URI } from '@tests/helpers/oauth'
import { authorizeClient, beginPending, signIn } from '@tests/helpers/oauthFlow'
import { freezeTime } from '@tests/helpers/time'

describe('/api/clients/<client_id>', () => {
  let db: TestDb

  beforeEach(async () => {
    db = await createTestDb()
    freezeTime()
  })

  const send = (method: string, id: string, body?: unknown, headers: Record<string, string> = {}) =>
    itemRoute({
      ...makeContext(
        new Request(url(`/api/clients/${id}`), {
          method,
          headers: { 'Content-Type': 'application/json', Origin: ISSUER, ...headers },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
        makeEnv(db),
      ),
      params: { id },
    })

  it('PUT 改名：去掉控制字元與前後空白，換發時間不變', async () => {
    const { client } = await signIn(db)
    const [before] = await listClients(db)

    const res = await send('PUT', client.client_id, { client_name: '  工作用\u0007 Claude ' })

    expect(res.status).toBe(200)
    const expected = { ...before, client_name: '工作用 Claude' }
    expect(await res.json()).toEqual({ client: expected })
    expect(await listClients(db)).toEqual([expected])
  })

  it.each([
    ['空白', '   ', '名稱不能是空的。'],
    ['超過 100 字', 'a'.repeat(101), '名稱最多 100 個字。'],
    ['不是字串', 5, '名稱不能是空的。'],
  ])('PUT：%s → 400，名稱不變', async (_label, name, message) => {
    const { client } = await signIn(db)

    const res = await send('PUT', client.client_id, { client_name: name })

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_request', message })
    expect((await getClient(db, client.client_id))!.client_name).toBe('Test client')
  })

  it('不存在的 client → PUT、DELETE 都 404', async () => {
    expect((await send('PUT', 'nope', { client_name: 'x' })).status).toBe(404)
    expect((await send('DELETE', 'nope')).status).toBe(404)
  })

  it('DELETE 解除綁定：每一條授權鏈的 token 立即失效，註冊資料保留，其他 client 不受影響', async () => {
    const { client, tokens } = await signIn(db)
    const second = await authorizeClient(db, client.client_id)
    const secondTokens = await exchangeCode(db, client.client_id, second.code, REDIRECT_URI, second.verifier)
    const other = await signIn(db)

    const res = await send('DELETE', client.client_id)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'unbound' })
    for (const t of [tokens, secondTokens]) {
      expect(await verifyAccessToken(db, t.access_token)).toBe(false)
      await expect(refresh(db, client.client_id, t.refresh_token)).rejects.toThrow()
    }
    expect(await verifyAccessToken(db, other.tokens.access_token)).toBe(true)
    expect((await listClients(db)).map((c) => c.client_id)).toEqual([other.client.client_id])
    expect(await getClient(db, client.client_id)).not.toBeNull()
  })

  it('解除綁定也清掉還沒用掉的授權碼與待核准請求，之後可以重新授權', async () => {
    const { client } = await signIn(db)
    const unused = await authorizeClient(db, client.client_id)
    const pending = await beginPending(db, client.client_id)

    await send('DELETE', client.client_id)

    await expect(exchangeCode(db, client.client_id, unused.code, REDIRECT_URI, unused.verifier)).rejects.toThrow()
    expect((await decide(db, pending.requestId, true)).kind).not.toBe('approved')

    const again = await authorizeClient(db, client.client_id)
    const tokens = await exchangeCode(db, client.client_id, again.code, REDIRECT_URI, again.verifier)
    expect(await verifyAccessToken(db, tokens.access_token)).toBe(true)
  })

  it('別的 Origin → 403，什麼都沒變', async () => {
    const { client, tokens } = await signIn(db)
    const evil = { Origin: 'https://evil.example' }

    expect((await send('PUT', client.client_id, { client_name: 'x' }, evil)).status).toBe(403)
    expect((await send('DELETE', client.client_id, undefined, evil)).status).toBe(403)
    expect(await verifyAccessToken(db, tokens.access_token)).toBe(true)
    expect((await getClient(db, client.client_id))!.client_name).toBe('Test client')
  })

  it('沒登入 → 401', async () => {
    const request = new Request(url('/api/clients/abc'), { method: 'DELETE' })
    expect((await middleware(makeContext(request, makeEnv(db)))).status).toBe(401)
  })
})
