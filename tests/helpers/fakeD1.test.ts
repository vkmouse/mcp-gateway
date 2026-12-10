import { describe, expect, it } from 'vitest'

import { createFakeD1, createTestDb } from './fakeD1'

describe('fakeD1（測試用的假 D1）', () => {
  it('first 沒有資料時回 null，有資料時回物件', async () => {
    const db = createFakeD1()
    db.sqlite.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)')
    expect(await db.prepare('SELECT * FROM t WHERE id = ?').bind(1).first()).toBeNull()

    await db.prepare('INSERT INTO t (id, name) VALUES (?, ?)').bind(1, 'a').run()
    expect(await db.prepare('SELECT * FROM t WHERE id = ?').bind(1).first()).toEqual({ id: 1, name: 'a' })
  })

  it('first 帶欄位名稱時只回該欄位的值', async () => {
    const db = createFakeD1()
    db.sqlite.exec("CREATE TABLE t (id INTEGER, name TEXT); INSERT INTO t VALUES (1, 'a')")
    expect(await db.prepare('SELECT * FROM t').first('name')).toBe('a')
  })

  it('run 回報影響筆數', async () => {
    const db = createFakeD1()
    db.sqlite.exec('CREATE TABLE t (id INTEGER); INSERT INTO t VALUES (1), (2), (3)')
    const r = await db.prepare('DELETE FROM t WHERE id < ?').bind(3).run()
    expect(r.meta.changes).toBe(2)
  })

  it('all 回傳所有資料列', async () => {
    const db = createFakeD1()
    db.sqlite.exec('CREATE TABLE t (id INTEGER); INSERT INTO t VALUES (1), (2)')
    const { results } = await db.prepare('SELECT id FROM t ORDER BY id').all<{ id: number }>()
    expect(results).toEqual([{ id: 1 }, { id: 2 }])
  })

  it('DELETE … RETURNING 取出一次就沒了（一次性消耗的基礎）', async () => {
    const db = createFakeD1()
    db.sqlite.exec("CREATE TABLE t (k TEXT PRIMARY KEY, v TEXT); INSERT INTO t VALUES ('a', 'x')")
    const sql = 'DELETE FROM t WHERE k = ? RETURNING v'
    expect(await db.prepare(sql).bind('a').first()).toEqual({ v: 'x' })
    expect(await db.prepare(sql).bind('a').first()).toBeNull()
  })

  it('batch 在同一個交易內：任何一條失敗，前面的也要還原', async () => {
    const db = createFakeD1()
    db.sqlite.exec('CREATE TABLE t (id INTEGER PRIMARY KEY)')
    await expect(
      db.batch([
        db.prepare('INSERT INTO t (id) VALUES (1)'),
        db.prepare('INSERT INTO t (id) VALUES (1)'), // 主鍵重複，會失敗
      ]),
    ).rejects.toThrow()
    expect(await db.prepare('SELECT COUNT(*) AS n FROM t').first('n')).toBe(0)
  })

  it('createTestDb 已建好 schema.ts 的所有資料表', async () => {
    const db = await createTestDb()
    const { results } = await db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all<{ name: string }>()
    expect(results.map((r) => r.name)).toEqual([
      'admin_throttle',
      'backends',
      'oauth_access_tokens',
      'oauth_clients',
      'oauth_codes',
      'oauth_pending',
      'oauth_refresh_tokens',
      'tool_cache',
    ])
  })
})
