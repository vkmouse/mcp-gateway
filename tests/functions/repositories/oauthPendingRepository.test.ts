import { beforeEach, describe, expect, it } from 'vitest'

import { insertOAuthClient } from '@functions/repositories/oauthClientRepository'
import {
  consumeOAuthPending,
  countOAuthPending,
  deleteExpiredOAuthPending,
  existsActiveOAuthPending,
  findOAuthPendingView,
  insertOAuthPending,
} from '@functions/repositories/oauthPendingRepository'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'

const NOW = 1_000_000

const pending = (id: string, expiresAt: number, state: string | null = 'st') => ({
  request_id: id,
  client_id: 'c1',
  redirect_uri: 'http://localhost/cb',
  state,
  code_challenge: 'x'.repeat(43),
  expires_at: expiresAt,
})

describe('oauthPendingRepository', () => {
  let db: TestDb
  beforeEach(async () => {
    db = await createTestDb()
    await insertOAuthClient(db, { client_id: 'c1', client_name: 'My Client', redirect_uris: '[]', created_at: 1 })
  })

  it('countOAuthPending 回傳筆數', async () => {
    expect(await countOAuthPending(db)).toBe(0)
    await insertOAuthPending(db, pending('a', NOW + 10))
    expect(await countOAuthPending(db)).toBe(1)
  })

  it('deleteExpiredOAuthPending 刪掉 expires_at <= now 的，保留還沒到期的', async () => {
    await insertOAuthPending(db, pending('past', NOW - 1))
    await insertOAuthPending(db, pending('edge', NOW))
    await insertOAuthPending(db, pending('future', NOW + 1))

    await deleteExpiredOAuthPending(db, NOW)

    const { results } = await db.prepare('SELECT request_id FROM oauth_pending').all<{ request_id: string }>()
    expect(results.map((r) => r.request_id)).toEqual(['future'])
  })

  describe('findOAuthPendingView', () => {
    it('回傳 client 名稱與 redirect_uri（join oauth_clients）', async () => {
      await insertOAuthPending(db, pending('a', NOW + 10))
      expect(await findOAuthPendingView(db, 'a', NOW)).toEqual({
        client_name: 'My Client',
        redirect_uri: 'http://localhost/cb',
      })
    })

    it('已過期（expires_at <= now）回 null', async () => {
      await insertOAuthPending(db, pending('a', NOW))
      expect(await findOAuthPendingView(db, 'a', NOW)).toBeNull()
    })

    it('不存在回 null', async () => {
      expect(await findOAuthPendingView(db, 'nope', NOW)).toBeNull()
    })

    it('對應的 client 已不存在回 null', async () => {
      await insertOAuthPending(db, { ...pending('a', NOW + 10), client_id: 'ghost' })
      expect(await findOAuthPendingView(db, 'a', NOW)).toBeNull()
    })
  })

  describe('existsActiveOAuthPending', () => {
    it('存在且未到期為 true', async () => {
      await insertOAuthPending(db, pending('a', NOW + 1))
      expect(await existsActiveOAuthPending(db, 'a', NOW)).toBe(true)
    })

    it('已到期或不存在為 false', async () => {
      await insertOAuthPending(db, pending('a', NOW))
      expect(await existsActiveOAuthPending(db, 'a', NOW)).toBe(false)
      expect(await existsActiveOAuthPending(db, 'nope', NOW)).toBe(false)
    })
  })

  describe('consumeOAuthPending（一次性消耗）', () => {
    it('取出內容並刪除，第二次取回 null', async () => {
      await insertOAuthPending(db, pending('a', NOW + 10))

      expect(await consumeOAuthPending(db, 'a')).toEqual({
        client_id: 'c1',
        redirect_uri: 'http://localhost/cb',
        state: 'st',
        code_challenge: 'x'.repeat(43),
      })
      expect(await consumeOAuthPending(db, 'a')).toBeNull()
      expect(await countOAuthPending(db)).toBe(0)
    })

    it('state 沒帶時以 null 取回', async () => {
      await insertOAuthPending(db, pending('a', NOW + 10, null))
      expect(await consumeOAuthPending(db, 'a')).toMatchObject({ state: null })
    })

    it('只消耗指定的那一筆', async () => {
      await insertOAuthPending(db, pending('a', NOW + 10))
      await insertOAuthPending(db, pending('b', NOW + 10))
      await consumeOAuthPending(db, 'a')
      expect(await existsActiveOAuthPending(db, 'b', NOW)).toBe(true)
    })

    it('同時送出兩次，只有一個拿得到', async () => {
      await insertOAuthPending(db, pending('a', NOW + 10))
      const results = await Promise.all([consumeOAuthPending(db, 'a'), consumeOAuthPending(db, 'a')])
      expect(results.filter((r) => r !== null)).toHaveLength(1)
    })
  })
})
