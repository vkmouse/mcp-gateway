import { beforeEach, describe, expect, it } from 'vitest'

import {
  deleteToolCache,
  findToolCache,
  listToolCaches,
  upsertToolCache,
} from '@functions/repositories/toolCacheRepository'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'

describe('toolCacheRepository（每個後端一列）', () => {
  let db: TestDb
  beforeEach(async () => {
    db = await createTestDb()
  })

  it('沒有快取時 find 回 null、list 回空陣列', async () => {
    expect(await findToolCache(db, 'github')).toBeNull()
    expect(await listToolCaches(db)).toEqual([])
  })

  it('upsert 之後可以讀回', async () => {
    await upsertToolCache(db, 'github', '[{"name":"a"}]', 100)
    expect(await findToolCache(db, 'github')).toEqual({ backend_name: 'github', tools_json: '[{"name":"a"}]', fetched_at: 100 })
  })

  it('再次 upsert 同一個後端是覆寫，不是新增一列', async () => {
    await upsertToolCache(db, 'github', '[1]', 100)
    await upsertToolCache(db, 'github', '[2]', 200)
    expect(await listToolCaches(db)).toEqual([{ backend_name: 'github', tools_json: '[2]', fetched_at: 200 }])
  })

  it('不同後端各自一列，互不影響', async () => {
    await upsertToolCache(db, 'github', '[1]', 100)
    await upsertToolCache(db, 'docs', '[2]', 200)
    expect(await findToolCache(db, 'docs')).toMatchObject({ tools_json: '[2]' })
    expect(await findToolCache(db, 'github')).toMatchObject({ tools_json: '[1]' })
    expect(await listToolCaches(db)).toHaveLength(2)
  })

  it('delete 只刪那個後端的快取；刪不存在的不會出錯', async () => {
    await upsertToolCache(db, 'github', '[1]', 100)
    await upsertToolCache(db, 'docs', '[2]', 200)
    await deleteToolCache(db, 'github')
    await deleteToolCache(db, 'nope')
    expect(await findToolCache(db, 'github')).toBeNull()
    expect(await findToolCache(db, 'docs')).not.toBeNull()
  })
})
