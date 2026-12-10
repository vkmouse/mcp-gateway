import { beforeEach, describe, expect, it } from 'vitest'

import { checkBackends } from '@functions/services/backendStatusService'
import { makeConfig } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { hangUntilAborted, jsonResponse, sseEvent, sseResponse, stubBackends, toolsPage } from '@tests/helpers/backendStub'
import { backendUrl, seedBackend } from '@tests/helpers/seed'
import { freezeTime, T0 } from '@tests/helpers/time'

const cfg = makeConfig()

describe('checkBackends', () => {
  let db: TestDb
  beforeEach(async () => {
    db = await createTestDb()
    freezeTime()
  })

  it('沒有後端回空陣列', async () => {
    expect(await checkBackends(cfg, [])).toEqual([])
  })

  it('後端正常回了 tools/list → online，附工具數量與主機名稱', async () => {
    const row = await seedBackend(db, 'github', { url: 'https://adapter.example.com:8443/mcp/github?secret=1' })
    stubBackends(() => toolsPage([{ name: 'a' }, { name: 'b' }]))

    expect(await checkBackends(cfg, [row])).toEqual([
      { name: 'github', state: 'online', enabled: true, latencyMs: expect.any(Number), toolCount: 2, host: 'adapter.example.com:8443', checkedAt: T0 },
    ])
  })

  it('用該後端自己的網址與 token 探測，只取 tools/list 第一頁', async () => {
    const row = await seedBackend(db, 'github', { token: 'its-own-token' })
    const { sent } = stubBackends(() => toolsPage([]))
    await checkBackends(cfg, [row])
    expect(sent).toHaveLength(1)
    expect(sent[0]!.url).toBe(backendUrl('github'))
    expect(sent[0]!.headers.get('Authorization')).toBe('Bearer its-own-token')
    expect(sent[0]!.headers.get('Mcp-Method')).toBe('tools/list')
  })

  it('工具清單還有下一頁 → 數量不完整，toolCount 是 null', async () => {
    const row = await seedBackend(db, 'github')
    stubBackends(() => toolsPage([{ name: 'a' }], 'more'))
    expect((await checkBackends(cfg, [row]))[0]).toMatchObject({ state: 'online', toolCount: null })
  })

  it('後端用 SSE 回（mcp-adapter 的行為）也算 online', async () => {
    const row = await seedBackend(db, 'github')
    stubBackends(() => sseResponse(sseEvent({ jsonrpc: '2.0', id: 'x', result: { tools: [{ name: 'a' }] } })))
    expect((await checkBackends(cfg, [row]))[0]).toMatchObject({ state: 'online', toolCount: 1 })
  })

  it('停用的後端：state 是 disabled，不探測', async () => {
    const row = await seedBackend(db, 'off', { enabled: false })
    const { sent } = stubBackends(() => toolsPage([]))
    expect((await checkBackends(cfg, [row]))[0]).toMatchObject({
      name: 'off',
      state: 'disabled',
      enabled: false,
      latencyMs: 0,
      toolCount: null,
    })
    expect(sent).toHaveLength(0)
  })

  it.each([
    ['連不上', () => { throw new TypeError('fetch failed') }, 'offline'],
    ['token 被拒', () => new Response('no', { status: 401 }), 'auth'],
    ['504', () => new Response('x', { status: 504 }), 'timeout'],
    ['回的不是 MCP', () => new Response('<html/>', { headers: { 'Content-Type': 'text/html' } }), 'bad_response'],
    ['回了 JSON-RPC 錯誤', () => jsonResponse({ jsonrpc: '2.0', id: 'x', error: { code: -32601, message: 'no' } }), 'bad_response'],
    ['result 沒有 tools', () => jsonResponse({ jsonrpc: '2.0', id: 'x', result: {} }), 'bad_response'],
  ])('%s → %s', async (_label, handler, state) => {
    const row = await seedBackend(db, 'github')
    stubBackends(handler)
    expect((await checkBackends(cfg, [row]))[0]).toMatchObject({ state, toolCount: null })
  })

  it('token 解不開 → token_error，而且不送出請求', async () => {
    const row = await seedBackend(db, 'github', { key: 'a-different-key-0123456789-0123456789' })
    const { sent } = stubBackends(() => toolsPage([]))
    expect((await checkBackends(cfg, [row]))[0]).toMatchObject({ state: 'token_error', toolCount: null })
    expect(sent).toHaveLength(0)
  })

  it('探測有自己較短的逾時（不是 BACKEND_TIMEOUT_MS 那麼久）；比它更短的設定優先', async () => {
    const row = await seedBackend(db, 'github')
    stubBackends(hangUntilAborted)
    const r = await checkBackends(makeConfig({ backendTimeoutMs: 20 }), [row])
    expect(r[0]).toMatchObject({ state: 'timeout' })
  })

  it('每個後端各自探測、各自的結果；一個離線不影響其他（並行）', async () => {
    const a = await seedBackend(db, 'alpha')
    const b = await seedBackend(db, 'beta')
    const c = await seedBackend(db, 'gamma', { enabled: false })
    stubBackends((sent) => (sent.url.endsWith('/alpha') ? toolsPage([{ name: 'x' }]) : new Response('no', { status: 403 })))

    const result = await checkBackends(cfg, [a, b, c])
    expect(result.map((r) => [r.name, r.state])).toEqual([
      ['alpha', 'online'],
      ['beta', 'auth'],
      ['gamma', 'disabled'],
    ])
  })

  it('檢查失敗會記 log（含後端名稱）', async () => {
    const row = await seedBackend(db, 'github')
    stubBackends(() => new Response('no', { status: 401 }))
    await checkBackends(cfg, [row])
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('[backend:github] 狀態檢查失敗：auth'))
  })

  it('網址壞掉時 host 是空字串，不丟例外', async () => {
    const row = await seedBackend(db, 'github', { url: 'not a url' })
    stubBackends(() => {
      throw new TypeError('Invalid URL')
    })
    expect((await checkBackends(cfg, [row]))[0]).toMatchObject({ host: '', state: 'offline' })
  })
})
