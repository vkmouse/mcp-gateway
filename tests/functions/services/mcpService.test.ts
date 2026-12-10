import { beforeEach, describe, expect, it } from 'vitest'

import { handleRequest } from '@functions/services/mcpService'
import { ERR, META_PROTOCOL_VERSION, META_SERVER_INFO, PROTOCOL_VERSION, SERVER_INFO } from '@functions/utils/mcpProtocol'
import {
  abortError,
  jsonResponse,
  sseEvent,
  sseResponse,
  stubBackends,
  timeoutError,
  toolsPage,
} from '@tests/helpers/backendStub'
import { BACKEND_TOKEN, makeConfig, url } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { mcpRequest } from '@tests/helpers/mcp'
import { backendUrl, seedBackend, seedToolCache } from '@tests/helpers/seed'
import { freezeTime, T0 } from '@tests/helpers/time'

const cfg = makeConfig()

/** 任意 body 的 POST /mcp。 */
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(url('/mcp'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

/** 取出 SSE 文字裡最後一則事件的 JSON。 */
function lastSseData(text: string): any {
  const lines = text.split('\n').filter((l) => l.startsWith('data: '))
  return JSON.parse(lines[lines.length - 1]!.slice('data: '.length))
}

describe('mcpService.handleRequest', () => {
  let db: TestDb

  beforeEach(async () => {
    db = await createTestDb()
    freezeTime()
  })

  const handle = (request: Request) => handleRequest(request, cfg, db)

  describe('請求格式', () => {
    it('Content-Length 宣告超過 8 MB → 413', async () => {
      const res = await handle(post({ jsonrpc: '2.0', id: 1, method: 'x' }, { 'Content-Length': String(9 * 1024 * 1024) }))
      expect(res.status).toBe(413)
      expect(await res.json()).toMatchObject({ id: null, error: { code: ERR.INVALID_REQUEST } })
    })

    it('不是 JSON → 400 Parse error', async () => {
      const res = await handle(post('not json'))
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ jsonrpc: '2.0', id: null, error: { code: ERR.PARSE_ERROR, message: 'Parse error' } })
    })

    it.each([
      ['JSON 不是物件', '[1]'],
      ['jsonrpc 不是 2.0', '{"jsonrpc":"1.0","id":1,"method":"x"}'],
      ['沒有 method', '{"jsonrpc":"2.0","id":1}'],
      ['method 不是字串', '{"jsonrpc":"2.0","id":1,"method":5}'],
      ['id 不是字串或數字', '{"jsonrpc":"2.0","id":{},"method":"x"}'],
    ])('%s → 400 Invalid Request', async (_label, body) => {
      const res = await handle(post(body))
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ id: null, error: { code: ERR.INVALID_REQUEST } })
    })

    it.each(['2025-06-18', '2025-11-25', '2099-01-01'])('版本 %s → 400，列出支援的版本並帶回 id', async (version) => {
      const res = await handle(post({ jsonrpc: '2.0', id: 9, method: 'initialize' }, { 'MCP-Protocol-Version': version }))
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({
        jsonrpc: '2.0',
        id: 9,
        error: {
          code: ERR.UNSUPPORTED_VERSION,
          message: 'Unsupported protocol version',
          data: { supported: [PROTOCOL_VERSION], requested: version },
        },
      })
    })

    it('舊世代 client（沒帶版本標頭的 initialize）被拒絕', async () => {
      const res = await handle(post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }))
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ error: { code: ERR.HEADER_MISMATCH } })
    })

    it('沒有 id 的是 notification：202 沒有內容', async () => {
      const res = await handle(post({ jsonrpc: '2.0', method: 'notifications/cancelled' }))
      expect(res.status).toBe(202)
      expect(await res.text()).toBe('')
    })

    it('notification 也要先通過版本檢查', async () => {
      const res = await handle(post({ jsonrpc: '2.0', method: 'x' }, { 'MCP-Protocol-Version': '2099-01-01' }))
      expect(res.status).toBe(400)
    })

    it('標頭與 body 對不上 → -32020，帶 id', async () => {
      const res = await handle(mcpRequest('tools/list', {}, { 'Mcp-Method': 'tools/call' }, 42))
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ id: 42, error: { code: ERR.HEADER_MISMATCH } })
    })
  })

  describe('方法分派', () => {
    it('server/discover：gateway 自己回支援的版本與能力', async () => {
      const res = await handle(mcpRequest('server/discover'))
      expect(await res.json()).toEqual({
        jsonrpc: '2.0',
        id: 1,
        result: {
          resultType: 'complete',
          supportedVersions: [PROTOCOL_VERSION],
          capabilities: { tools: {} },
          ttlMs: 300_000,
          cacheScope: 'private',
          _meta: { [META_SERVER_INFO]: SERVER_INFO },
        },
      })
    })

    it.each(['ping', 'resources/list', 'subscriptions/listen'])('%s → 404 Method not found', async (method) => {
      const res = await handle(mcpRequest(method))
      expect(res.status).toBe(404)
      expect(await res.json()).toMatchObject({ error: { code: ERR.METHOD_NOT_FOUND } })
    })

    it('tools/list：聚合各後端的快取並加上前綴，停用的後端不出現', async () => {
      await seedBackend(db, 'github')
      await seedBackend(db, 'docs')
      await seedBackend(db, 'off', { enabled: false })
      await seedToolCache(db, 'github', [{ name: 'echo' }], T0 - 100)
      await seedToolCache(db, 'docs', [{ name: 'echo' }])
      await seedToolCache(db, 'off', [{ name: 'echo' }])

      const body: any = await (await handle(mcpRequest('tools/list'))).json()

      expect(body.result).toEqual({
        resultType: 'complete',
        tools: [{ name: 'docs__echo' }, { name: 'github__echo' }],
        ttlMs: 200_000,
        cacheScope: 'private',
        _meta: { [META_SERVER_INFO]: SERVER_INFO },
      })
    })

    it('tools/list：沒有快取時向後端重抓', async () => {
      await seedBackend(db, 'github')
      stubBackends(() => toolsPage([{ name: 'fresh' }]))
      const body: any = await (await handle(mcpRequest('tools/list'))).json()
      expect(body.result.tools).toEqual([{ name: 'github__fresh' }])
    })
  })

  describe('tools/call', () => {
    beforeEach(async () => {
      await seedBackend(db, 'github')
      await seedBackend(db, 'docs')
      await seedToolCache(db, 'github', [
        {
          name: 'echo',
          inputSchema: { type: 'object', properties: { region: { type: 'string', 'x-mcp-header': 'Region' } } },
        },
      ])
    })

    const call = (headers: Record<string, string> = {}, params: Record<string, unknown> = {}) =>
      mcpRequest('tools/call', { name: 'github__echo', arguments: { text: 'hi' }, ...params }, headers)

    it('只送到前綴指定的後端，body 與 Mcp-Name 換回原始名稱，回應原樣轉給 client', async () => {
      const reply = { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'hi' }] } }
      const { sent } = stubBackends(() => jsonResponse(reply))

      const res = await handle(call({}, { _meta: { progressToken: 'p1' } }))

      expect(sent).toHaveLength(1)
      expect(sent[0]!.url).toBe(backendUrl('github'))
      expect(sent[0]!.headers.get('Mcp-Name')).toBe('echo')
      expect(sent[0]!.headers.get('Mcp-Method')).toBe('tools/call')
      expect(JSON.parse(sent[0]!.body)).toMatchObject({
        id: 1,
        params: {
          name: 'echo',
          arguments: { text: 'hi' },
          _meta: { [META_PROTOCOL_VERSION]: PROTOCOL_VERSION, progressToken: 'p1' },
        },
      })
      expect(await res.json()).toEqual(reply)
    })

    it('帶後端自己的 token；client 的 Authorization、Origin 不轉送', async () => {
      const { sent } = stubBackends(() => jsonResponse({ jsonrpc: '2.0', id: 1, result: {} }))
      await handle(call({ Authorization: 'Bearer client-token', Origin: 'https://claude.ai' }))

      expect(sent[0]!.headers.get('Authorization')).toBe(`Bearer ${BACKEND_TOKEN}`)
      expect(sent[0]!.headers.has('Origin')).toBe(false)
    })

    it('Mcp-Param-* 依 inputSchema 驗證後轉給後端', async () => {
      const { sent } = stubBackends(() => jsonResponse({ jsonrpc: '2.0', id: 1, result: {} }))
      await handle(call({ 'Mcp-Param-Region': 'eu' }, { arguments: { region: 'eu' } }))
      expect(sent[0]!.headers.get('Mcp-Param-Region')).toBe('eu')
    })

    it('Mcp-Param-* 缺少 → -32020，不打擾後端', async () => {
      const { fetchMock } = stubBackends(() => jsonResponse({}))
      const res = await handle(call({}, { arguments: { region: 'eu' } }))

      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ error: { code: ERR.HEADER_MISMATCH } })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it.each(['echo', 'nope__echo', 'github__'])('%s → -32602 Unknown tool，不打擾後端', async (name) => {
      const { fetchMock } = stubBackends(() => jsonResponse({}))
      const res = await handle(mcpRequest('tools/call', { name }))

      expect(await res.json()).toMatchObject({ error: { code: ERR.INVALID_PARAMS, message: `Unknown tool: ${name}` } })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('停用的後端 → Unknown tool', async () => {
      await seedBackend(db, 'off', { enabled: false })
      const res = await handle(mcpRequest('tools/call', { name: 'off__echo' }))
      expect(await res.json()).toMatchObject({ error: { code: ERR.INVALID_PARAMS } })
    })

    it('後端的 JSON-RPC 錯誤原樣轉給 client', async () => {
      const error = { jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'bad args' } }
      stubBackends(() => jsonResponse(error, 400))
      const res = await handle(call())
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual(error)
    })

    it.each([
      ['offline', () => { throw new TypeError('fetch failed') }, 'is offline'],
      ['timeout', () => { throw timeoutError() }, 'did not finish in time'],
      ['timeout（AbortError）', () => { throw abortError() }, 'did not finish in time'],
      ['auth', () => new Response('no', { status: 401 }), 'token mismatch'],
      ['bad_response', () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } }), 'unexpected response'],
    ])('後端 %s → isError 結果，指名後端', async (_label, backend, hint) => {
      stubBackends(backend)
      const res = await handle(call())

      expect(res.status).toBe(200)
      const body: any = await res.json()
      expect(body).toMatchObject({ id: 1, result: { resultType: 'complete', isError: true } })
      expect(body.result.content[0].text).toContain(hint)
      expect(body.result.content[0].text).toContain('github')
    })

    it('儲存的 token 解不開 → isError 結果，不打擾後端', async () => {
      await seedBackend(db, 'broken', { key: 'another-key-0123456789-0123456789' })
      await seedToolCache(db, 'broken', [{ name: 'echo' }])
      const { fetchMock } = stubBackends(() => jsonResponse({}))

      const body: any = await (await handle(mcpRequest('tools/call', { name: 'broken__echo' }))).json()

      expect(body.result.isError).toBe(true)
      expect(body.result.content[0].text).toContain('stored token')
      expect(fetchMock).not.toHaveBeenCalled()
    })

    describe('串流回應（SSE）', () => {
      const progress = sseEvent({ jsonrpc: '2.0', method: 'notifications/progress', params: {} })

      it('有送出最終結果就原樣轉送', async () => {
        const final = sseEvent({ jsonrpc: '2.0', id: 1, result: { content: [] } })
        stubBackends(() => sseResponse(progress, final))
        const res = await handle(call())

        expect(res.headers.get('Content-Type')).toBe('text/event-stream')
        expect(await res.text()).toBe(progress + final)
      })

      it('最終結果前就斷線：補一則「連線中斷」的錯誤結果', async () => {
        stubBackends(() => sseResponse(progress))
        const text = await (await handle(call())).text()

        expect(text.startsWith(progress)).toBe(true)
        const last = lastSseData(text)
        expect(last).toMatchObject({ id: 1, result: { resultType: 'complete', isError: true } })
        expect(last.result.content[0].text).toContain('was lost')
      })

      it('因逾時而斷：補一則「逾時」的錯誤結果', async () => {
        stubBackends(() => {
          const body = new ReadableStream<Uint8Array>({
            start(c) {
              c.enqueue(new TextEncoder().encode(progress))
            },
            pull(c) {
              c.error(timeoutError())
            },
          })
          return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
        })
        const last = lastSseData(await (await handle(call())).text())
        expect(last.result.content[0].text).toContain('did not finish in time')
      })
    })
  })
})
