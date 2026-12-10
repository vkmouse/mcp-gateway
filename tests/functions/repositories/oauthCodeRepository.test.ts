import { beforeEach, describe, expect, it } from 'vitest'

import {
  consumeOAuthCode,
  countOAuthCodes,
  deleteExpiredOAuthCodes,
  insertOAuthCode,
} from '@functions/repositories/oauthCodeRepository'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'

const NOW = 1_000_000
const code = (hash: string, expiresAt: number) => ({
  code_hash: hash,
  client_id: 'c1',
  redirect_uri: 'http://localhost/cb',
  code_challenge: 'x'.repeat(43),
  expires_at: expiresAt,
})

describe('oauthCodeRepository', () => {
  let db: TestDb
  beforeEach(async () => {
    db = await createTestDb()
  })

  it('countOAuthCodes 回傳筆數', async () => {
    expect(await countOAuthCodes(db)).toBe(0)
    await insertOAuthCode(db, code('h1', NOW + 10))
    expect(await countOAuthCodes(db)).toBe(1)
  })

  it('deleteExpiredOAuthCodes 刪掉 expires_at <= now 的', async () => {
    await insertOAuthCode(db, code('past', NOW - 1))
    await insertOAuthCode(db, code('edge', NOW))
    await insertOAuthCode(db, code('future', NOW + 1))

    await deleteExpiredOAuthCodes(db, NOW)

    expect(await countOAuthCodes(db)).toBe(1)
    expect(await consumeOAuthCode(db, 'future')).not.toBeNull()
  })

  describe('consumeOAuthCode（用完即刪）', () => {
    it('取出內容（不含 code_hash）並刪除，第二次取回 null', async () => {
      await insertOAuthCode(db, code('h1', NOW + 10))

      expect(await consumeOAuthCode(db, 'h1')).toEqual({
        client_id: 'c1',
        redirect_uri: 'http://localhost/cb',
        code_challenge: 'x'.repeat(43),
        expires_at: NOW + 10,
      })
      expect(await consumeOAuthCode(db, 'h1')).toBeNull()
    })

    it('不存在回 null', async () => {
      expect(await consumeOAuthCode(db, 'nope')).toBeNull()
    })

    it('不檢查是否過期：過期的照樣取出並刪除，是否有效交給 service 判斷', async () => {
      await insertOAuthCode(db, code('old', NOW - 100))
      expect(await consumeOAuthCode(db, 'old')).toMatchObject({ expires_at: NOW - 100 })
      expect(await countOAuthCodes(db)).toBe(0)
    })

    it('同時送出兩次，只有一個拿得到', async () => {
      await insertOAuthCode(db, code('h1', NOW + 10))
      const results = await Promise.all([consumeOAuthCode(db, 'h1'), consumeOAuthCode(db, 'h1')])
      expect(results.filter((r) => r !== null)).toHaveLength(1)
    })
  })
})
