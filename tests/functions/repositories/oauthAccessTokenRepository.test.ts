import { beforeEach, describe, expect, it } from 'vitest'

import {
  buildDeleteExpiredOAuthAccessTokensStatement,
  buildDeleteOAuthAccessTokensByFamilyStatement,
  buildInsertOAuthAccessTokenStatement,
  deleteOAuthAccessToken,
  findOAuthAccessTokenExpiresAt,
} from '@functions/repositories/oauthAccessTokenRepository'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'

const NOW = 1_000_000

async function add(db: TestDb, hash: string, family: string, expiresAt: number) {
  await db.batch([buildInsertOAuthAccessTokenStatement(db, { token_hash: hash, family, expires_at: expiresAt })])
}

const hashes = async (db: TestDb) =>
  (await db.prepare('SELECT token_hash FROM oauth_access_tokens ORDER BY token_hash').all<{ token_hash: string }>()).results.map(
    (r) => r.token_hash,
  )

describe('oauthAccessTokenRepository', () => {
  let db: TestDb
  beforeEach(async () => {
    db = await createTestDb()
  })

  it('新增後可查到到期時間', async () => {
    await add(db, 'h1', 'f1', NOW + 60)
    expect(await findOAuthAccessTokenExpiresAt(db, 'h1')).toBe(NOW + 60)
  })

  it('查不到回 null', async () => {
    expect(await findOAuthAccessTokenExpiresAt(db, 'nope')).toBeNull()
  })

  it('deleteOAuthAccessToken 刪掉指定的 token', async () => {
    await add(db, 'h1', 'f1', NOW + 60)
    await add(db, 'h2', 'f1', NOW + 60)
    await deleteOAuthAccessToken(db, 'h1')
    expect(await hashes(db)).toEqual(['h2'])
  })

  it('刪除已過期的 statement 刪掉 expires_at <= now 的', async () => {
    await add(db, 'past', 'f', NOW - 1)
    await add(db, 'edge', 'f', NOW)
    await add(db, 'future', 'f', NOW + 1)
    await db.batch([buildDeleteExpiredOAuthAccessTokensStatement(db, NOW)])
    expect(await hashes(db)).toEqual(['future'])
  })

  it('依 family 刪除只動到同一條授權鏈', async () => {
    await add(db, 'a1', 'fa', NOW + 60)
    await add(db, 'a2', 'fa', NOW + 60)
    await add(db, 'b1', 'fb', NOW + 60)
    await db.batch([buildDeleteOAuthAccessTokensByFamilyStatement(db, 'fa')])
    expect(await hashes(db)).toEqual(['b1'])
  })
})
