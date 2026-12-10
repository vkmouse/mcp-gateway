import { beforeEach, describe, expect, it } from 'vitest'

import {
  countOAuthClients,
  deleteReclaimableOAuthClients,
  findOAuthClientById,
  insertOAuthClient,
} from '@functions/repositories/oauthClientRepository'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'

const NOW = 1_000_000

const client = (id: string, createdAt: number) => ({
  client_id: id,
  client_name: `name-${id}`,
  redirect_uris: '["http://localhost/cb"]',
  created_at: createdAt,
})

/** 直接塞一筆 refresh token，指定閒置與絕對到期時間。 */
function addRefresh(db: TestDb, clientId: string, idleExpires: number, absExpires: number, hash = `r-${clientId}`) {
  db.sqlite
    .prepare('INSERT INTO oauth_refresh_tokens VALUES (?, ?, ?, ?, ?, ?, NULL)')
    .run(hash, clientId, 'fam', NOW - 10, idleExpires, absExpires)
}

const remaining = async (db: TestDb) =>
  (await db.prepare('SELECT client_id FROM oauth_clients ORDER BY client_id').all<{ client_id: string }>()).results.map(
    (r) => r.client_id,
  )

describe('oauthClientRepository', () => {
  let db: TestDb
  beforeEach(async () => {
    db = await createTestDb()
  })

  it('新增後可用 client_id 查到', async () => {
    await insertOAuthClient(db, client('a', 1))
    expect(await findOAuthClientById(db, 'a')).toEqual(client('a', 1))
  })

  it('查不到回 null', async () => {
    expect(await findOAuthClientById(db, 'nope')).toBeNull()
  })

  it('client_id 重複會失敗', async () => {
    await insertOAuthClient(db, client('a', 1))
    await expect(insertOAuthClient(db, client('a', 2))).rejects.toThrow()
  })

  it('countOAuthClients 回傳筆數', async () => {
    expect(await countOAuthClients(db)).toBe(0)
    await insertOAuthClient(db, client('a', 1))
    await insertOAuthClient(db, client('b', 2))
    expect(await countOAuthClients(db)).toBe(2)
  })

  describe('deleteReclaimableOAuthClients（回收沒有有效 refresh token 的 client）', () => {
    beforeEach(async () => {
      await insertOAuthClient(db, client('old', 1))
      await insertOAuthClient(db, client('mid', 2))
      await insertOAuthClient(db, client('new', 3))
    })

    it('建立時間最舊的先刪，最多刪 limit 筆', async () => {
      await deleteReclaimableOAuthClients(db, NOW, 2)
      expect(await remaining(db)).toEqual(['new'])
    })

    it('limit 比可回收的數量大時，全部可回收的都刪', async () => {
      await deleteReclaimableOAuthClients(db, NOW, 10)
      expect(await remaining(db)).toEqual([])
    })

    it('有未過期 refresh token 的 client 不會被刪', async () => {
      addRefresh(db, 'old', NOW + 100, NOW + 100)
      await deleteReclaimableOAuthClients(db, NOW, 10)
      expect(await remaining(db)).toEqual(['old'])
    })

    it('閒置到期（idle_expires <= now）的 refresh token 不算有效', async () => {
      addRefresh(db, 'old', NOW, NOW + 100)
      await deleteReclaimableOAuthClients(db, NOW, 1)
      expect(await remaining(db)).toEqual(['mid', 'new'])
    })

    it('絕對到期（abs_expires <= now）的 refresh token 不算有效', async () => {
      addRefresh(db, 'old', NOW + 100, NOW)
      await deleteReclaimableOAuthClients(db, NOW, 1)
      expect(await remaining(db)).toEqual(['mid', 'new'])
    })

    it('只要有一枚有效就保留，即使另一枚已過期', async () => {
      addRefresh(db, 'old', NOW, NOW, 'expired')
      addRefresh(db, 'old', NOW + 100, NOW + 100, 'valid')
      await deleteReclaimableOAuthClients(db, NOW, 1)
      expect(await remaining(db)).toEqual(['new', 'old'])
    })
  })
})
