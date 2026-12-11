import { describe, expect, it } from 'vitest'

import { onRequest } from '@functions/api/initdb'
import { callRoute, makeEnv, url } from '@tests/helpers/context'
import { createFakeD1, createTestDb } from '@tests/helpers/fakeD1'

// 登入檢查在 api/_middleware.ts（見 auth.test.ts），這裡只測路由本身。
const initdb = (method = 'POST') => new Request(url('/api/initdb'), { method })

describe('POST /api/initdb', () => {
  it('資料庫還沒初始化（第一次）：建立資料表', async () => {
    const db = createFakeD1()
    const res = await callRoute(onRequest, initdb(), makeEnv(db))

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ message: 'Database initialized successfully' })
    expect(await db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'").first('n')).toBe(8)
  })

  it('資料庫已初始化：重新初始化會清空所有資料', async () => {
    const db = await createTestDb()
    db.sqlite.exec("INSERT INTO oauth_clients VALUES ('c', 'n', '[]', 1)")

    const res = await callRoute(onRequest, initdb(), makeEnv(db))

    expect(res.status).toBe(200)
    expect(await db.prepare('SELECT COUNT(*) AS n FROM oauth_clients').first('n')).toBe(0)
  })

  it('不需要任何金鑰設定：BACKEND_TOKEN_KEY 沒設也能初始化', async () => {
    const db = createFakeD1()
    const res = await callRoute(onRequest, initdb(), makeEnv(db, { BACKEND_TOKEN_KEY: undefined as unknown as string }))
    expect(res.status).toBe(200)
  })

  it.each(['GET', 'PUT', 'DELETE'])('%s 回 405，Allow: POST，資料不受影響', async (method) => {
    const db = await createTestDb()
    db.sqlite.exec("INSERT INTO oauth_clients VALUES ('c', 'n', '[]', 1)")

    const res = await callRoute(onRequest, initdb(method), makeEnv(db))

    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('POST')
    expect(await db.prepare('SELECT COUNT(*) AS n FROM oauth_clients').first('n')).toBe(1)
  })
})
