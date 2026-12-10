import { beforeEach, describe, expect, it } from 'vitest'

import {
  buildDeleteExpiredOAuthRefreshTokensStatement,
  buildDeleteOAuthRefreshTokensByFamilyStatement,
  buildInsertOAuthRefreshTokenStatement,
  deleteOAuthRefreshToken,
  findOAuthRefreshTokenByHash,
  markOAuthRefreshTokenUsed,
} from '@functions/repositories/oauthRefreshTokenRepository'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'

const NOW = 1_000_000

async function add(db: TestDb, hash: string, opts: { family?: string; idle?: number; abs?: number } = {}) {
  await db.batch([
    buildInsertOAuthRefreshTokenStatement(db, {
      token_hash: hash,
      client_id: 'c1',
      family: opts.family ?? 'f1',
      created_at: NOW - 10,
      idle_expires: opts.idle ?? NOW + 100,
      abs_expires: opts.abs ?? NOW + 200,
    }),
  ])
}

const hashes = async (db: TestDb) =>
  (await db.prepare('SELECT token_hash FROM oauth_refresh_tokens ORDER BY token_hash').all<{ token_hash: string }>()).results.map(
    (r) => r.token_hash,
  )

describe('oauthRefreshTokenRepository', () => {
  let db: TestDb
  beforeEach(async () => {
    db = await createTestDb()
  })

  it('新增的 token 查得到，used_at 為 null（鏈上最新的一個）', async () => {
    await add(db, 'h1')
    expect(await findOAuthRefreshTokenByHash(db, 'h1')).toEqual({
      client_id: 'c1',
      family: 'f1',
      idle_expires: NOW + 100,
      abs_expires: NOW + 200,
      used_at: null,
    })
  })

  it('查不到回 null', async () => {
    expect(await findOAuthRefreshTokenByHash(db, 'nope')).toBeNull()
  })

  it('deleteOAuthRefreshToken 只刪指定的', async () => {
    await add(db, 'h1')
    await add(db, 'h2')
    await deleteOAuthRefreshToken(db, 'h1')
    expect(await hashes(db)).toEqual(['h2'])
  })

  describe('markOAuthRefreshTokenUsed（原子標記已使用）', () => {
    it('第一次成功並寫入 used_at', async () => {
      await add(db, 'h1')
      expect(await markOAuthRefreshTokenUsed(db, 'h1', NOW)).toBe(true)
      expect(await findOAuthRefreshTokenByHash(db, 'h1')).toMatchObject({ used_at: NOW })
    })

    it('已被標記過再標記回 false，且不覆蓋原本的 used_at', async () => {
      await add(db, 'h1')
      await markOAuthRefreshTokenUsed(db, 'h1', NOW)
      expect(await markOAuthRefreshTokenUsed(db, 'h1', NOW + 50)).toBe(false)
      expect(await findOAuthRefreshTokenByHash(db, 'h1')).toMatchObject({ used_at: NOW })
    })

    it('不存在回 false', async () => {
      expect(await markOAuthRefreshTokenUsed(db, 'nope', NOW)).toBe(false)
    })

    it('同時送出兩次，只有一個成功', async () => {
      await add(db, 'h1')
      const results = await Promise.all([
        markOAuthRefreshTokenUsed(db, 'h1', NOW),
        markOAuthRefreshTokenUsed(db, 'h1', NOW),
      ])
      expect(results.filter(Boolean)).toHaveLength(1)
    })
  })

  describe('刪除已過期的 statement', () => {
    it('閒置到期（idle_expires <= now）就刪', async () => {
      await add(db, 'idle', { idle: NOW, abs: NOW + 100 })
      await add(db, 'ok', { idle: NOW + 1, abs: NOW + 100 })
      await db.batch([buildDeleteExpiredOAuthRefreshTokensStatement(db, NOW)])
      expect(await hashes(db)).toEqual(['ok'])
    })

    it('絕對到期（abs_expires <= now）就刪', async () => {
      await add(db, 'abs', { idle: NOW + 100, abs: NOW })
      await add(db, 'ok', { idle: NOW + 100, abs: NOW + 1 })
      await db.batch([buildDeleteExpiredOAuthRefreshTokensStatement(db, NOW)])
      expect(await hashes(db)).toEqual(['ok'])
    })
  })

  it('依 family 刪除整條授權鏈（含已用過的），不動其他鏈', async () => {
    await add(db, 'a1', { family: 'fa' })
    await add(db, 'a2', { family: 'fa' })
    await markOAuthRefreshTokenUsed(db, 'a1', NOW)
    await add(db, 'b1', { family: 'fb' })

    await db.batch([buildDeleteOAuthRefreshTokensByFamilyStatement(db, 'fa')])

    expect(await hashes(db)).toEqual(['b1'])
  })
})
