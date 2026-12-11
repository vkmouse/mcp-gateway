import { beforeEach, describe, expect, it } from 'vitest'

import { onRequest as toolsRoute } from '@functions/api/backends/[name]/tools'
import { makeConfig, makeContext, makeEnv, url } from '@tests/helpers/context'
import { stubBackends, toolsPage } from '@tests/helpers/backendStub'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { seedBackend, seedToolCache } from '@tests/helpers/seed'
import { freezeTime, T0 } from '@tests/helpers/time'

const FRESH_S = makeConfig().toolsFreshMs / 1000

describe('GET /api/backends/<name>/tools', () => {
  let db: TestDb
  let clock: ReturnType<typeof freezeTime>

  beforeEach(async () => {
    db = await createTestDb()
    clock = freezeTime()
  })

  const get = (name: string) =>
    toolsRoute({ ...makeContext(new Request(url(`/api/backends/${name}/tools`)), makeEnv(db)), params: { name } })

  it('快取新鮮：回工具名稱、標題與說明（不含其他欄位），不碰後端', async () => {
    await seedBackend(db, 'github')
    await seedToolCache(db, 'github', [
      { name: 'create_issue', title: 'Create issue', description: 'Open an issue.', inputSchema: { type: 'object' } },
      { name: 'list_repos' },
      { title: 'no name' },
    ])
    const { sent } = stubBackends(() => toolsPage([]))

    const res = await get('github')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      tools: [{ name: 'create_issue', title: 'Create issue', description: 'Open an issue.' }, { name: 'list_repos' }],
      fetched_at: T0,
      stale: false,
    })
    expect(sent).toHaveLength(0)
  })

  it('快取過期：重抓並回新的取得時間', async () => {
    await seedBackend(db, 'github')
    await seedToolCache(db, 'github', [{ name: 'old' }])
    stubBackends(() => toolsPage([{ name: 'new' }]))
    clock.advance(FRESH_S)

    expect(await (await get('github')).json()).toEqual({ tools: [{ name: 'new' }], fetched_at: T0 + FRESH_S, stale: false })
  })

  it('過期且重抓失敗：回舊快取並標 stale', async () => {
    await seedBackend(db, 'github')
    await seedToolCache(db, 'github', [{ name: 'old' }])
    stubBackends(() => {
      throw new TypeError('fetch failed')
    })
    clock.advance(FRESH_S)

    expect(await (await get('github')).json()).toEqual({ tools: [{ name: 'old' }], fetched_at: T0, stale: true })
  })

  it('從沒取得過、這次也抓不到：空清單、fetched_at 為 null', async () => {
    await seedBackend(db, 'github')
    stubBackends(() => {
      throw new TypeError('fetch failed')
    })

    expect(await (await get('github')).json()).toEqual({ tools: [], fetched_at: null, stale: false })
  })

  it('停用的後端仍回快取內容', async () => {
    await seedBackend(db, 'github', { enabled: false })
    await seedToolCache(db, 'github', [{ name: 'cached' }])
    stubBackends(() => toolsPage([]))

    expect(await (await get('github')).json()).toMatchObject({ tools: [{ name: 'cached' }] })
  })

  it('後端不存在 → 404', async () => {
    const res = await get('nope')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
  })

  it('只接受 GET', async () => {
    await seedBackend(db, 'github')
    const res = await toolsRoute({
      ...makeContext(new Request(url('/api/backends/github/tools'), { method: 'POST' }), makeEnv(db)),
      params: { name: 'github' },
    })
    expect(res.status).toBe(405)
  })
})
