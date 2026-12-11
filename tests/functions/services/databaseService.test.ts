import { describe, expect, it } from 'vitest'

import { initialize } from '@functions/services/databaseService'
import { createFakeD1, createTestDb } from '@tests/helpers/fakeD1'

describe('databaseService.initialize', () => {
  it('在空的資料庫上建立所有資料表', async () => {
    const db = createFakeD1()
    await initialize(db)
    expect(await db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'").first('n')).toBe(7)
  })

  it('在已有資料的資料庫上會全部清空（OAuth 授權、後端設定與工具快取都沒了）', async () => {
    const db = await createTestDb()
    db.sqlite.exec("INSERT INTO oauth_clients VALUES ('c', 'n', '[]', 1)")
    db.sqlite.exec("INSERT INTO tool_cache VALUES ('github', '[]', 1)")
    db.sqlite.exec("INSERT INTO backends VALUES ('github', 'https://x.test/mcp', 'v1.a.b', 1, 1, 1)")

    await initialize(db)

    for (const table of ['oauth_clients', 'tool_cache', 'backends']) {
      expect(await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first('n')).toBe(0)
    }
  })

  it('記錄 log', async () => {
    await initialize(createFakeD1())
    expect(console.log).toHaveBeenCalledWith('[db] 資料庫已重新初始化')
  })
})
