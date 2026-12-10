import { beforeEach, describe, expect, it } from 'vitest'

import * as toolCacheRepository from '@functions/repositories/toolCacheRepository'
import { EMPTY_RETRY_MS, findBackendTools, getBackendTools, STALE_RETRY_MS } from '@functions/services/toolListService'
import { makeConfig } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { hangUntilAborted, jsonResponse, stubBackends, toolsPage } from '@tests/helpers/backendStub'
import { backendUrl, seedBackend, seedToolCache } from '@tests/helpers/seed'
import { freezeTime, T0 } from '@tests/helpers/time'

const cfg = makeConfig()
const FRESH = cfg.toolsFreshMs

describe('toolListService', () => {
  let db: TestDb
  let clock: ReturnType<typeof freezeTime>

  beforeEach(async () => {
    db = await createTestDb()
    clock = freezeTime()
  })

  /** 依後端網址回不同的工具清單；沒列到的後端視為離線。 */
  const backendsServe = (served: Record<string, unknown[]>) =>
    stubBackends((sent) => {
      const name = sent.url.split('/').pop()!
      if (!(name in served)) throw new TypeError('fetch failed')
      return toolsPage(served[name]!)
    })

  describe('getBackendTools', () => {
    it('沒有後端：回空陣列，不送任何請求', async () => {
      const { sent } = backendsServe({})
      expect(await getBackendTools(cfg, db, [])).toEqual([])
      expect(sent).toHaveLength(0)
    })

    it('快取新鮮：直接回，不碰後端；ttl 是剩餘的新鮮時間', async () => {
      const github = await seedBackend(db, 'github')
      await seedToolCache(db, 'github', [{ name: 'cached' }], T0)
      const { sent } = backendsServe({ github: [{ name: 'live' }] })
      clock.advance(100)

      expect(await getBackendTools(cfg, db, [github])).toEqual([
        { backend: 'github', tools: [{ name: 'cached' }], ttlMs: FRESH - 100_000 },
      ])
      expect(sent).toHaveLength(0)
    })

    it('快取過期：當下重抓並更新 D1，ttl 是完整的新鮮時間', async () => {
      const github = await seedBackend(db, 'github')
      await seedToolCache(db, 'github', [{ name: 'old' }], T0)
      const { sent } = backendsServe({ github: [{ name: 'new' }] })
      clock.advance(FRESH / 1000)

      expect(await getBackendTools(cfg, db, [github])).toEqual([{ backend: 'github', tools: [{ name: 'new' }], ttlMs: FRESH }])
      expect(sent.map((s) => s.url)).toEqual([backendUrl('github')])
      expect(await toolCacheRepository.findToolCache(db, 'github')).toEqual({
        backend_name: 'github',
        tools_json: '[{"name":"new"}]',
        fetched_at: T0 + FRESH / 1000,
      })
    })

    it('從沒有快取：抓取並寫入 D1', async () => {
      const github = await seedBackend(db, 'github')
      backendsServe({ github: [{ name: 'a' }] })
      expect(await getBackendTools(cfg, db, [github])).toEqual([{ backend: 'github', tools: [{ name: 'a' }], ttlMs: FRESH }])
      expect(await toolCacheRepository.findToolCache(db, 'github')).not.toBeNull()
    })

    it('重抓失敗：仍回舊快取（請 client 較早再來問），不動 D1', async () => {
      const github = await seedBackend(db, 'github')
      await seedToolCache(db, 'github', [{ name: 'old' }], T0)
      backendsServe({})
      clock.advance(FRESH / 1000 + 1)

      expect(await getBackendTools(cfg, db, [github])).toEqual([{ backend: 'github', tools: [{ name: 'old' }], ttlMs: STALE_RETRY_MS }])
      expect((await toolCacheRepository.findToolCache(db, 'github'))?.fetched_at).toBe(T0)
    })

    it('從沒成功抓過、重抓又失敗的後端不在結果裡', async () => {
      const github = await seedBackend(db, 'github')
      backendsServe({})
      expect(await getBackendTools(cfg, db, [github])).toEqual([])
      expect(await toolCacheRepository.listToolCaches(db)).toEqual([])
    })

    it('各後端各自判斷：新鮮的不抓，過期的才抓', async () => {
      const a = await seedBackend(db, 'alpha')
      const b = await seedBackend(db, 'beta')
      await seedToolCache(db, 'alpha', [{ name: 'a-cached' }], T0)
      await seedToolCache(db, 'beta', [{ name: 'b-old' }], T0 - 10_000)
      const { sent } = backendsServe({ alpha: [{ name: 'a-live' }], beta: [{ name: 'b-live' }] })

      const result = await getBackendTools(cfg, db, [a, b])
      expect(result.map((r) => [r.backend, r.tools])).toEqual([
        ['alpha', [{ name: 'a-cached' }]],
        ['beta', [{ name: 'b-live' }]],
      ])
      expect(sent.map((s) => s.url)).toEqual([backendUrl('beta')])
    })

    it('一個後端失敗不影響其他後端', async () => {
      const a = await seedBackend(db, 'alpha')
      const b = await seedBackend(db, 'beta')
      backendsServe({ beta: [{ name: 'b' }] })
      const result = await getBackendTools(cfg, db, [a, b])
      expect(result.map((r) => r.backend)).toEqual(['beta'])
    })

    it('多個後端並行重抓：每個都送出請求之後才有任何一個回來（最壞只等單一後端，不加總）', async () => {
      const a = await seedBackend(db, 'alpha')
      const b = await seedBackend(db, 'beta')
      let started = 0
      const release: Array<() => void> = []
      stubBackends(
        () =>
          new Promise<Response>((resolve) => {
            started++
            release.push(() => resolve(toolsPage([{ name: 't' }])))
            if (started === 2) release.forEach((r) => r())
          }),
      )
      const result = await getBackendTools(cfg, db, [a, b])
      expect(started).toBe(2)
      expect(result).toHaveLength(2)
    })

    it('TOOLS_CACHE_FRESH_MS = 0：每次都重抓', async () => {
      const github = await seedBackend(db, 'github')
      await seedToolCache(db, 'github', [{ name: 'cached' }], T0)
      const { sent } = backendsServe({ github: [{ name: 'live' }] })
      const result = await getBackendTools(makeConfig({ toolsFreshMs: 0 }), db, [github])
      expect(result[0]!.tools).toEqual([{ name: 'live' }])
      expect(sent).toHaveLength(1)
    })

    it('壞掉的快取（不是 JSON 陣列）視同沒有快取', async () => {
      const github = await seedBackend(db, 'github')
      db.sqlite.exec(`INSERT INTO tool_cache VALUES ('github', '{"not":"array"}', ${T0})`)
      backendsServe({ github: [{ name: 'live' }] })
      expect((await getBackendTools(cfg, db, [github]))[0]!.tools).toEqual([{ name: 'live' }])
    })

    it('token 解不開：不送請求；有舊快取就用舊的，沒有就略過這個後端', async () => {
      const broken = await seedBackend(db, 'broken', { key: 'a-different-key-0123456789-0123456789' })
      const stale = await seedBackend(db, 'stale', { key: 'a-different-key-0123456789-0123456789' })
      await seedToolCache(db, 'stale', [{ name: 'old' }], T0 - 10_000)
      const { sent } = backendsServe({})

      const result = await getBackendTools(cfg, db, [broken, stale])
      expect(sent).toHaveLength(0)
      expect(result.map((r) => r.backend)).toEqual(['stale'])
    })

    it('重抓逾時（backendTimeoutMs 很短）也只是失敗，不會卡住', async () => {
      const github = await seedBackend(db, 'github')
      stubBackends(hangUntilAborted)
      expect(await getBackendTools(makeConfig({ backendTimeoutMs: 20 }), db, [github])).toEqual([])
    })

    it('重抓時不合法的工具定義已被排除，寫進快取的是乾淨的清單', async () => {
      const github = await seedBackend(db, 'github')
      backendsServe({ github: [{ name: 'ok' }, { description: 'no name' }] })
      await getBackendTools(cfg, db, [github])
      expect(JSON.parse((await toolCacheRepository.findToolCache(db, 'github'))!.tools_json)).toEqual([{ name: 'ok' }])
    })
  })

  describe('findBackendTools（tools/call 用）', () => {
    it('有快取就用，不管新不新鮮，也不去重抓', async () => {
      const github = await seedBackend(db, 'github')
      await seedToolCache(db, 'github', [{ name: 'cached' }], T0 - 99_999)
      const { sent } = backendsServe({ github: [{ name: 'live' }] })
      expect(await findBackendTools(cfg, db, github)).toEqual([{ name: 'cached' }])
      expect(sent).toHaveLength(0)
    })

    it('完全沒有快取：抓一次並寫入', async () => {
      const github = await seedBackend(db, 'github')
      backendsServe({ github: [{ name: 'live' }] })
      expect(await findBackendTools(cfg, db, github)).toEqual([{ name: 'live' }])
      expect(await toolCacheRepository.findToolCache(db, 'github')).not.toBeNull()
    })

    it('沒有快取而且後端抓不到 → null', async () => {
      const github = await seedBackend(db, 'github')
      backendsServe({})
      expect(await findBackendTools(cfg, db, github)).toBeNull()
    })
  })

  it('EMPTY_RETRY_MS 比 STALE_RETRY_MS 短（還沒有清單的後端要更早再問）', () => {
    expect(EMPTY_RETRY_MS).toBeLessThan(STALE_RETRY_MS)
  })

  it('後端回的 tools/list 不是合法 JSON-RPC 時當作失敗', async () => {
    const github = await seedBackend(db, 'github')
    stubBackends(() => jsonResponse('garbage'))
    expect(await getBackendTools(cfg, db, [github])).toEqual([])
  })
})
