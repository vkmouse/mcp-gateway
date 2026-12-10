import { beforeEach, describe, expect, it } from 'vitest'

import {
  deleteBackend,
  findBackend,
  insertBackend,
  listBackends,
  updateBackend,
  type BackendRow,
} from '@functions/repositories/backendRepository'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'

const row = (name: string, overrides: Partial<BackendRow> = {}): BackendRow => ({
  name,
  url: `https://adapter.example.com/mcp/${name}`,
  token_enc: 'v1.iv.data',
  enabled: 1,
  created_at: 100,
  updated_at: 100,
  ...overrides,
})

describe('backendRepository', () => {
  let db: TestDb
  beforeEach(async () => {
    db = await createTestDb()
  })

  it('沒有後端時 list 回空陣列、find 回 null', async () => {
    expect(await listBackends(db)).toEqual([])
    expect(await findBackend(db, 'github')).toBeNull()
  })

  it('insert 之後可以 find 與 list（list 依名稱排序）', async () => {
    expect(await insertBackend(db, row('zeta'))).toBe(true)
    expect(await insertBackend(db, row('alpha'))).toBe(true)
    expect(await findBackend(db, 'alpha')).toEqual(row('alpha'))
    expect((await listBackends(db)).map((b) => b.name)).toEqual(['alpha', 'zeta'])
  })

  it('名稱已存在時 insert 回 false，原本的資料不變', async () => {
    await insertBackend(db, row('github', { url: 'https://first.test/mcp' }))
    expect(await insertBackend(db, row('github', { url: 'https://second.test/mcp' }))).toBe(false)
    expect((await findBackend(db, 'github'))?.url).toBe('https://first.test/mcp')
  })

  it('update 改 url、token_enc、enabled、updated_at；name 與 created_at 不變', async () => {
    await insertBackend(db, row('github'))
    const ok = await updateBackend(
      db,
      row('github', { url: 'https://new.test/mcp', token_enc: 'v1.new.tok', enabled: 0, created_at: 999, updated_at: 200 }),
    )
    expect(ok).toBe(true)
    expect(await findBackend(db, 'github')).toEqual(
      row('github', { url: 'https://new.test/mcp', token_enc: 'v1.new.tok', enabled: 0, created_at: 100, updated_at: 200 }),
    )
  })

  it('update 找不到後端回 false', async () => {
    expect(await updateBackend(db, row('ghost'))).toBe(false)
  })

  it('delete 刪掉後回 true，再刪一次回 false，其他後端不受影響', async () => {
    await insertBackend(db, row('a'))
    await insertBackend(db, row('b'))
    expect(await deleteBackend(db, 'a')).toBe(true)
    expect(await deleteBackend(db, 'a')).toBe(false)
    expect((await listBackends(db)).map((x) => x.name)).toEqual(['b'])
  })
})
