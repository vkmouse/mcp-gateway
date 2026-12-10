import { describe, expect, it } from 'vitest'

import {
  fetchBackendTools,
  openTarget,
  postBackend,
  readRpcMessage,
  toolsListBody,
  type BackendTarget,
} from '@functions/services/backendService'
import { META_PROTOCOL_VERSION, PROTOCOL_VERSION } from '@functions/utils/mcpProtocol'
import { BACKEND_TOKEN, BACKEND_TOKEN_KEY, makeConfig } from '@tests/helpers/context'
import { abortError, hangUntilAborted, jsonResponse, sseEvent, sseResponse, stubBackends, timeoutError, toolsPage } from '@tests/helpers/backendStub'
import { createTestDb } from '@tests/helpers/fakeD1'
import { seedBackend } from '@tests/helpers/seed'

const target: BackendTarget = { name: 'github', url: 'https://adapter.example.com/mcp/github', token: BACKEND_TOKEN }
const call = (extra: Partial<Parameters<typeof postBackend>[1]> = {}, timeoutMs = 5000, t = target) =>
  postBackend(t, { body: '{"x":1}', method: 'tools/call', ...extra }, timeoutMs)

describe('openTarget', () => {
  it('用 BACKEND_TOKEN_KEY 解開 token，回傳可以直接呼叫的後端', async () => {
    const db = await createTestDb()
    const row = await seedBackend(db, 'github', { token: 'plain-token-value' })
    expect(await openTarget(makeConfig(), row)).toEqual({ name: 'github', url: row.url, token: 'plain-token-value' })
  })

  it('金鑰換過（解不開）回 null 並記 log，log 裡不含 token', async () => {
    const db = await createTestDb()
    const row = await seedBackend(db, 'github', { key: 'the-old-key-0123456789-0123456789-abc' })
    expect(await openTarget(makeConfig({ backendTokenKey: BACKEND_TOKEN_KEY }), row)).toBeNull()
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('[backend:github] token 解密失敗'))
  })
})

describe('postBackend', () => {
  it('以 POST 送到後端網址，帶 Bearer token、協定版本與方法標頭', async () => {
    const { sent } = stubBackends(() => jsonResponse({ jsonrpc: '2.0', id: 1, result: {} }))
    await call()

    expect(sent).toHaveLength(1)
    const req = sent[0]!
    expect(req.url).toBe(target.url)
    expect(req.method).toBe('POST')
    expect(req.body).toBe('{"x":1}')
    expect(req.headers.get('Authorization')).toBe(`Bearer ${BACKEND_TOKEN}`)
    expect(req.headers.get('MCP-Protocol-Version')).toBe(PROTOCOL_VERSION)
    expect(req.headers.get('Mcp-Method')).toBe('tools/call')
    expect(req.headers.get('Content-Type')).toBe('application/json')
    expect(req.headers.get('Accept')).toBe('application/json, text/event-stream')
  })

  it('Mcp-Name 依規格編碼（非 ASCII 用 Base64 哨兵），沒給就不帶', async () => {
    const { sent } = stubBackends(() => jsonResponse({}))
    await call({ name: 'echo' })
    await call({ name: '工具' })
    await call()
    expect(sent[0]!.headers.get('Mcp-Name')).toBe('echo')
    expect(sent[1]!.headers.get('Mcp-Name')).toBe(`=?base64?${Buffer.from('工具').toString('base64')}?=`)
    expect(sent[2]!.headers.get('Mcp-Name')).toBeNull()
  })

  it('額外的 Mcp-Param-* 標頭原樣帶上', async () => {
    const { sent } = stubBackends(() => jsonResponse({}))
    await call({ extraHeaders: [['Mcp-Param-Region', 'eu'], ['Mcp-Param-Count', '3']] })
    expect(sent[0]!.headers.get('Mcp-Param-Region')).toBe('eu')
    expect(sent[0]!.headers.get('Mcp-Param-Count')).toBe('3')
  })

  it('不跟著轉址（避免 token 被帶去別的網址），並設了逾時訊號', async () => {
    const { sent } = stubBackends(() => jsonResponse({}))
    await call()
    expect(sent[0]!.redirect).toBe('manual')
    expect(sent[0]!.signal).toBeInstanceOf(AbortSignal)
  })

  it('回 JSON → ok，內容原樣、不快取', async () => {
    stubBackends(() => jsonResponse({ jsonrpc: '2.0', id: 1, result: { a: 1 } }))
    const r = await call()
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.response.headers.get('Content-Type')).toBe('application/json')
    expect(r.response.headers.get('Cache-Control')).toBe('no-store')
    expect(await r.response.json()).toEqual({ jsonrpc: '2.0', id: 1, result: { a: 1 } })
  })

  it('回 SSE → ok，串流原樣轉送並關掉代理緩衝', async () => {
    const event = sseEvent({ jsonrpc: '2.0', id: 1, result: {} })
    stubBackends(() => sseResponse(event))
    const r = await call()
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.response.headers.get('Content-Type')).toBe('text/event-stream')
    expect(r.response.headers.get('X-Accel-Buffering')).toBe('no')
    expect(await r.response.text()).toBe(event)
  })

  it.each([401, 403])('HTTP %i → auth（token 被後端拒絕）', async (status) => {
    stubBackends(() => new Response('no', { status }))
    expect(await call()).toMatchObject({ ok: false, kind: 'auth', detail: `HTTP ${status}` })
  })

  it('連不上（fetch 丟例外）→ offline', async () => {
    stubBackends(() => {
      throw new TypeError('fetch failed')
    })
    expect(await call()).toMatchObject({ ok: false, kind: 'offline' })
  })

  it.each([
    ['TimeoutError', timeoutError],
    ['AbortError', abortError],
  ])('%s → timeout', async (_name, make) => {
    stubBackends(() => {
      throw make()
    })
    expect(await call()).toMatchObject({ ok: false, kind: 'timeout' })
  })

  it('真的超過 timeoutMs 就中止並回 timeout', async () => {
    stubBackends(hangUntilAborted)
    expect(await call({}, 20)).toMatchObject({ ok: false, kind: 'timeout' })
  })

  it.each([
    [500, 'offline'],
    [502, 'offline'],
    [530, 'offline'],
    [504, 'timeout'],
    [524, 'timeout'],
    [404, 'bad_response'],
    [418, 'bad_response'],
  ])('HTTP %i（不是 JSON-RPC）→ %s', async (status, kind) => {
    stubBackends(() => new Response('<html>err</html>', { status, headers: { 'Content-Type': 'text/html' } }))
    expect(await call()).toMatchObject({ ok: false, kind })
  })

  it('200 但回的不是 JSON 也不是 SSE → bad_response', async () => {
    stubBackends(() => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }))
    expect(await call()).toMatchObject({ ok: false, kind: 'bad_response' })
  })

  it('後端自己回的 JSON-RPC 錯誤（例如 400）原樣轉給 client，保留狀態碼', async () => {
    const body = { jsonrpc: '2.0', id: 1, error: { code: -32020, message: 'Header mismatch' } }
    stubBackends(() => jsonResponse(body, 400))
    const r = await call()
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.response.status).toBe(400)
    expect(await r.response.json()).toEqual(body)
  })

  it('非 2xx 的 JSON 但不是 JSON-RPC → 依狀態碼分類', async () => {
    stubBackends(() => jsonResponse({ error: 'boom' }, 500))
    expect(await call()).toMatchObject({ ok: false, kind: 'offline' })
    stubBackends(() => jsonResponse({ error: 'nope' }, 404))
    expect(await call()).toMatchObject({ ok: false, kind: 'bad_response' })
  })
})

describe('readRpcMessage', () => {
  it('JSON 回應直接解析；壞掉的 JSON、不是物件回 null', async () => {
    expect(await readRpcMessage(jsonResponse({ jsonrpc: '2.0', id: 1, result: { a: 1 } }))).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: { a: 1 },
    })
    expect(await readRpcMessage(jsonResponse('not json'))).toBeNull()
    expect(await readRpcMessage(jsonResponse('[1,2]'))).toBeNull()
  })

  it('SSE 取最後一則帶 result 或 error 的事件，前面的進度通知略過', async () => {
    const progress = sseEvent({ jsonrpc: '2.0', method: 'notifications/progress', params: {} })
    const final = sseEvent({ jsonrpc: '2.0', id: 1, result: { done: true } })
    expect(await readRpcMessage(sseResponse(progress, final))).toMatchObject({ result: { done: true } })
    expect(await readRpcMessage(sseResponse(sseEvent({ jsonrpc: '2.0', id: 1, error: { code: 1, message: 'x' } })))).toMatchObject({
      error: { code: 1 },
    })
  })

  it('SSE 裡沒有最終結果（或內容壞掉）回 null；支援 : 註解心跳行', async () => {
    expect(await readRpcMessage(sseResponse(sseEvent({ jsonrpc: '2.0', method: 'x' })))).toBeNull()
    expect(await readRpcMessage(sseResponse('data: not-json\n\n'))).toBeNull()
    expect(await readRpcMessage(sseResponse(': ping\n\n', sseEvent({ jsonrpc: '2.0', id: 1, result: {} })))).toMatchObject({ id: 1 })
  })

  it('讀取中途失敗回 null', async () => {
    const broken = new Response(
      new ReadableStream({
        start(c) {
          c.error(new Error('reset'))
        },
      }),
    )
    expect(await readRpcMessage(broken)).toBeNull()
  })
})

describe('toolsListBody', () => {
  it('是帶 _meta 協定版本的 tools/list 請求；有 cursor 才帶 cursor', () => {
    const first = JSON.parse(toolsListBody('a'))
    expect(first).toMatchObject({ jsonrpc: '2.0', id: 'a', method: 'tools/list' })
    expect(first.params._meta[META_PROTOCOL_VERSION]).toBe(PROTOCOL_VERSION)
    expect(first.params).not.toHaveProperty('cursor')
    expect(JSON.parse(toolsListBody('b', 'next')).params.cursor).toBe('next')
  })
})

describe('fetchBackendTools', () => {
  it('取回一頁工具清單，以該後端的網址與 token 呼叫', async () => {
    const { sent } = stubBackends(() => toolsPage([{ name: 'a' }, { name: 'b' }]))
    expect(await fetchBackendTools(target, 5000)).toEqual([{ name: 'a' }, { name: 'b' }])
    expect(sent).toHaveLength(1)
    expect(sent[0]!.url).toBe(target.url)
    expect(sent[0]!.headers.get('Authorization')).toBe(`Bearer ${BACKEND_TOKEN}`)
    expect(sent[0]!.headers.get('Mcp-Method')).toBe('tools/list')
  })

  it('跟著 nextCursor 抓完所有頁面，依序合併', async () => {
    const { sent } = stubBackends((_s, i) =>
      i === 0 ? toolsPage([{ name: 'a' }], 'c1') : i === 1 ? toolsPage([{ name: 'b' }], 'c2') : toolsPage([{ name: 'c' }]),
    )
    expect(await fetchBackendTools(target, 5000)).toEqual([{ name: 'a' }, { name: 'b' }, { name: 'c' }])
    expect(sent.map((s) => JSON.parse(s.body).params.cursor)).toEqual([undefined, 'c1', 'c2'])
  })

  it('最多翻 20 頁，之後的不要了（並記 log）', async () => {
    const { sent } = stubBackends((_s, i) => toolsPage([{ name: `t${i}` }], 'more'))
    const tools = await fetchBackendTools(target, 5000)
    expect(sent).toHaveLength(20)
    expect(tools).toHaveLength(20)
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('超過 20 頁'))
  })

  it('後端用 SSE 回 tools/list（mcp-adapter 的行為）也讀得出來', async () => {
    stubBackends(() => sseResponse(sseEvent({ jsonrpc: '2.0', id: 'x', result: { tools: [{ name: 'a' }] } })))
    expect(await fetchBackendTools(target, 5000)).toEqual([{ name: 'a' }])
  })

  it('不合法的工具定義（x-mcp-header 不合規格、沒名稱）排除並記 log，其餘保留', async () => {
    stubBackends(() =>
      toolsPage([
        { name: 'ok' },
        { name: 'bad-number', inputSchema: { properties: { n: { type: 'number', 'x-mcp-header': 'N' } } } },
        { description: 'no name' },
      ]),
    )
    expect(await fetchBackendTools(target, 5000)).toEqual([{ name: 'ok' }])
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('排除不合法的工具 bad-number'))
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('排除不合法的工具 (no name)'))
  })

  it.each([
    ['後端連不上', () => { throw new TypeError('fetch failed') }],
    ['token 被拒', () => new Response('no', { status: 401 })],
    ['回應不是 JSON', () => new Response('x', { headers: { 'Content-Type': 'application/json' } })],
    ['回了 JSON-RPC 錯誤', () => jsonResponse({ jsonrpc: '2.0', id: 'x', error: { code: -32601, message: 'nope' } })],
    ['result 沒有 tools 陣列', () => jsonResponse({ jsonrpc: '2.0', id: 'x', result: { tools: 'nope' } })],
  ])('%s → null 並記 log（含後端名稱）', async (_label, handler) => {
    stubBackends(handler)
    expect(await fetchBackendTools(target, 5000)).toBeNull()
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('[backend:github]'))
  })

  it('中途某一頁失敗就整個失敗（不回只有一半的清單）', async () => {
    stubBackends((_s, i) => (i === 0 ? toolsPage([{ name: 'a' }], 'c1') : new Response('x', { status: 500 })))
    expect(await fetchBackendTools(target, 5000)).toBeNull()
  })
})
