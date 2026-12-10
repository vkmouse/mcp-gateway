import { beforeEach, describe, expect, it } from 'vitest'

import { onRequest } from '@functions/api/authorize/pending'
import { PENDING_TTL } from '@functions/utils/constants'
import { callRoute, makeEnv, url } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { REDIRECT_URI } from '@tests/helpers/oauth'
import { beginPending, newClient } from '@tests/helpers/oauthFlow'
import { freezeTime } from '@tests/helpers/time'

describe('GET /api/authorize/pending', () => {
  let db: TestDb
  let clock: ReturnType<typeof freezeTime>
  const call = (query: string, method = 'GET') =>
    callRoute(onRequest, new Request(url(`/api/authorize/pending${query}`), { method }), makeEnv(db))

  beforeEach(async () => {
    db = await createTestDb()
    clock = freezeTime()
  })

  it('回傳核准頁要顯示的 client 名稱與 redirect_uri', async () => {
    const client = await newClient(db)
    const { requestId } = await beginPending(db, client.client_id)

    const res = await call(`?rid=${requestId}`)

    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({ client_name: 'Test client', redirect_uri: REDIRECT_URI })
  })

  it.each([
    ['沒帶 rid', ''],
    ['rid 是空的', '?rid='],
    ['rid 不存在', '?rid=nope'],
    ['rid 超過 128 字元', `?rid=${'a'.repeat(129)}`],
  ])('%s → 404 gone', async (_label, query) => {
    const res = await call(query)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'gone' })
  })

  it('rid 剛好 128 字元會去查（只是查不到）', async () => {
    expect((await call(`?rid=${'a'.repeat(128)}`)).status).toBe(404)
  })

  it('請求過期後 → 404 gone', async () => {
    const client = await newClient(db)
    const { requestId } = await beginPending(db, client.client_id)
    clock.advance(PENDING_TTL)

    expect((await call(`?rid=${requestId}`)).status).toBe(404)
  })

  it('POST 回 405，Allow: GET', async () => {
    const res = await call('?rid=x', 'POST')
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('GET')
  })
})
