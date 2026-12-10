import { beforeEach, describe, expect, it } from 'vitest'

import { listAggregatedTools, resolveToolCall } from '@functions/services/aggregatorService'
import { EMPTY_RETRY_MS, STALE_RETRY_MS } from '@functions/services/toolListService'
import { makeConfig } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { stubBackends, toolsPage } from '@tests/helpers/backendStub'
import { seedBackend, seedToolCache } from '@tests/helpers/seed'
import { freezeTime, T0 } from '@tests/helpers/time'

const cfg = makeConfig()

describe('aggregatorService', () => {
  let db: TestDb
  let clock: ReturnType<typeof freezeTime>

  beforeEach(async () => {
    db = await createTestDb()
    clock = freezeTime()
  })

  const offline = () =>
    stubBackends(() => {
      throw new TypeError('fetch failed')
    })

  describe('listAggregatedTools', () => {
    it('沒有任何後端：空清單，請 client 早點再來問', async () => {
      expect(await listAggregatedTools(cfg, db)).toEqual({ tools: [], ttlMs: EMPTY_RETRY_MS })
    })

    it('工具名稱加上 <後端>__ 前綴，其他欄位原樣保留；後端依名稱排序、各後端內維持原順序', async () => {
      await seedBackend(db, 'zeta')
      await seedBackend(db, 'alpha')
      await seedToolCache(db, 'zeta', [{ name: 'z1', description: 'Z', inputSchema: { type: 'object' } }])
      await seedToolCache(db, 'alpha', [{ name: 'b' }, { name: 'a', title: 'A' }])

      const { tools } = await listAggregatedTools(cfg, db)
      expect(tools).toEqual([
        { name: 'alpha__b' },
        { name: 'alpha__a', title: 'A' },
        { name: 'zeta__z1', description: 'Z', inputSchema: { type: 'object' } },
      ])
    })

    it('停用的後端不出現在清單，也不被探測', async () => {
      await seedBackend(db, 'on')
      await seedBackend(db, 'off', { enabled: false })
      await seedToolCache(db, 'on', [{ name: 'a' }])
      await seedToolCache(db, 'off', [{ name: 'b' }])
      const { sent } = offline()

      expect((await listAggregatedTools(cfg, db)).tools).toEqual([{ name: 'on__a' }])
      expect(sent).toHaveLength(0)
    })

    it('後端離線時，工具清單照常從快取列出（不因離線而移除）', async () => {
      await seedBackend(db, 'github')
      await seedToolCache(db, 'github', [{ name: 'create_issue' }], T0 - 1_000_000)
      offline()

      const { tools, ttlMs } = await listAggregatedTools(cfg, db)
      expect(tools).toEqual([{ name: 'github__create_issue' }])
      expect(ttlMs).toBe(STALE_RETRY_MS)
    })

    it('從沒成功取得清單的後端不在清單裡，而且請 client 早點再來問', async () => {
      await seedBackend(db, 'good')
      await seedBackend(db, 'never')
      await seedToolCache(db, 'good', [{ name: 'a' }])
      offline()

      const { tools, ttlMs } = await listAggregatedTools(cfg, db)
      expect(tools).toEqual([{ name: 'good__a' }])
      expect(ttlMs).toBe(EMPTY_RETRY_MS)
    })

    it('ttl 取各後端最短的那個', async () => {
      await seedBackend(db, 'a')
      await seedBackend(db, 'b')
      await seedToolCache(db, 'a', [{ name: 'x' }], T0)
      await seedToolCache(db, 'b', [{ name: 'y' }], T0 - 100)
      expect((await listAggregatedTools(cfg, db)).ttlMs).toBe(cfg.toolsFreshMs - 100_000)
    })

    it('快取新鮮時完全不碰後端', async () => {
      await seedBackend(db, 'github')
      await seedToolCache(db, 'github', [{ name: 'a' }])
      const { sent } = stubBackends(() => toolsPage([]))
      await listAggregatedTools(cfg, db)
      expect(sent).toHaveLength(0)
    })

    it('過期的後端當下重抓，新清單立刻出現在聚合結果', async () => {
      await seedBackend(db, 'github')
      await seedToolCache(db, 'github', [{ name: 'old' }], T0)
      stubBackends(() => toolsPage([{ name: 'fresh' }]))
      clock.advance(cfg.toolsFreshMs / 1000)
      expect((await listAggregatedTools(cfg, db)).tools).toEqual([{ name: 'github__fresh' }])
    })

    it('快取裡沒有名稱的壞資料被略過，不讓整份清單壞掉', async () => {
      await seedBackend(db, 'github')
      await seedToolCache(db, 'github', [{ name: 'ok' }, { description: 'bad' }, null, 'str'])
      expect((await listAggregatedTools(cfg, db)).tools).toEqual([{ name: 'github__ok' }])
    })
  })

  describe('resolveToolCall', () => {
    it('依命名空間找到後端，回傳去掉前綴的工具名稱與該工具的 inputSchema', async () => {
      const github = await seedBackend(db, 'github')
      const schema = { type: 'object', properties: { r: { type: 'string', 'x-mcp-header': 'R' } } }
      await seedToolCache(db, 'github', [{ name: 'other' }, { name: 'create_issue', inputSchema: schema }])

      expect(await resolveToolCall(cfg, db, 'github__create_issue')).toEqual({
        backend: github,
        toolName: 'create_issue',
        inputSchema: schema,
      })
    })

    it('工具名稱自己含 __ 也能正確切開', async () => {
      await seedBackend(db, 'docs')
      await seedToolCache(db, 'docs', [{ name: 'a__b' }])
      expect(await resolveToolCall(cfg, db, 'docs__a__b')).toMatchObject({ toolName: 'a__b' })
    })

    it.each(['plain', '__x', 'nobody__x', 'Bad__x'])('%s：沒有前綴或後端不存在 → null', async (name) => {
      await seedBackend(db, 'github')
      expect(await resolveToolCall(cfg, db, name)).toBeNull()
    })

    it('後端已停用 → null', async () => {
      await seedBackend(db, 'off', { enabled: false })
      expect(await resolveToolCall(cfg, db, 'off__x')).toBeNull()
    })

    it('快取裡沒有這個工具：仍回傳後端（快取可能比後端舊，由後端判斷），inputSchema 為 undefined', async () => {
      await seedBackend(db, 'github')
      await seedToolCache(db, 'github', [{ name: 'known' }])
      expect(await resolveToolCall(cfg, db, 'github__brand_new')).toMatchObject({ toolName: 'brand_new', inputSchema: undefined })
    })

    it('沒有快取：抓一次拿 inputSchema；抓不到也照樣回傳後端', async () => {
      await seedBackend(db, 'github')
      const schema = { type: 'object' }
      stubBackends(() => toolsPage([{ name: 'x', inputSchema: schema }]))
      expect(await resolveToolCall(cfg, db, 'github__x')).toMatchObject({ inputSchema: schema })

      await db.prepare('DELETE FROM tool_cache').run()
      offline()
      expect(await resolveToolCall(cfg, db, 'github__x')).toMatchObject({ toolName: 'x', inputSchema: undefined })
    })
  })
})
