import { beforeEach, describe, expect, it } from 'vitest'

import { resetDatabase } from '@functions/repositories/schema'
import { createFakeD1, createTestDb, type TestDb } from '@tests/helpers/fakeD1'

const names = async (db: TestDb, type: 'table' | 'index') => {
  const { results } = await db
    .prepare('SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE ? ORDER BY name')
    .bind(type, 'sqlite_%')
    .all<{ name: string }>()
  return results.map((r) => r.name)
}

describe('resetDatabase', () => {
  let db: TestDb
  beforeEach(async () => {
    db = await createTestDb()
  })

  it('建出全部 8 張資料表', async () => {
    expect(await names(db, 'table')).toEqual([
      'backends',
      'client_usage',
      'oauth_access_tokens',
      'oauth_clients',
      'oauth_codes',
      'oauth_pending',
      'oauth_refresh_tokens',
      'tool_cache',
    ])
  })

  it('建出依 family 作廢整條授權鏈用的兩個索引', async () => {
    expect(await names(db, 'index')).toEqual(['idx_oauth_access_tokens_family', 'idx_oauth_refresh_tokens_family'])
  })

  it('可以在空的資料庫上執行（第一次初始化）', async () => {
    const empty = createFakeD1()
    await resetDatabase(empty)
    expect(await names(empty, 'table')).toHaveLength(8)
  })

  it('重複執行會把所有資料清空', async () => {
    db.sqlite.exec("INSERT INTO oauth_clients VALUES ('c', 'n', '[]', 1)")
    db.sqlite.exec("INSERT INTO tool_cache VALUES ('github', '[]', 1)")
    db.sqlite.exec("INSERT INTO backends VALUES ('github', 'https://x.test/mcp', 'v1.a.b', 1, 1, 1)")

    await resetDatabase(db)

    expect(await db.prepare('SELECT COUNT(*) AS n FROM oauth_clients').first('n')).toBe(0)
    expect(await db.prepare('SELECT COUNT(*) AS n FROM tool_cache').first('n')).toBe(0)
    expect(await db.prepare('SELECT COUNT(*) AS n FROM backends').first('n')).toBe(0)
  })

  it('backends 以 name 為主鍵，enabled 預設為 1', () => {
    db.sqlite.exec("INSERT INTO backends (name, url, token_enc, created_at, updated_at) VALUES ('a', 'https://x.test', 't', 1, 1)")
    expect(db.sqlite.prepare('SELECT enabled FROM backends').get()).toEqual({ enabled: 1 })
    expect(() =>
      db.sqlite.exec("INSERT INTO backends (name, url, token_enc, created_at, updated_at) VALUES ('a', 'https://y.test', 't', 1, 1)"),
    ).toThrow()
  })

  it('tool_cache 每個後端一列（以 backend_name 為主鍵）', () => {
    db.sqlite.exec("INSERT INTO tool_cache VALUES ('a', '[]', 1)")
    db.sqlite.exec("INSERT INTO tool_cache VALUES ('b', '[]', 1)")
    expect(() => db.sqlite.exec("INSERT INTO tool_cache VALUES ('a', '[]', 2)")).toThrow()
  })
})
