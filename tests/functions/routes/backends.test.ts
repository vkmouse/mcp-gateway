import { beforeEach, describe, expect, it } from 'vitest'

import { onRequest as itemRoute } from '@functions/api/backends/[name]'
import { onRequest as listRoute } from '@functions/api/backends/index'
import { onRequest as statusRoute } from '@functions/api/backends/status'
import { stubBackends, toolsPage } from '@tests/helpers/backendStub'
import { BACKEND_TOKEN, ISSUER, makeContext, makeEnv, url } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { backendUrl, seedBackend } from '@tests/helpers/seed'
import { freezeTime, T0 } from '@tests/helpers/time'

const input = { name: 'github', url: backendUrl('github'), token: BACKEND_TOKEN }

describe('/api/backends', () => {
  let db: TestDb

  beforeEach(async () => {
    db = await createTestDb()
    freezeTime()
  })

  const send = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    new Request(url(path), {
      method,
      headers: { 'Content-Type': 'application/json', Origin: ISSUER, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  const list = (request: Request) => listRoute(makeContext(request, makeEnv(db)))
  const item = (request: Request, name = 'github') =>
    itemRoute({ ...makeContext(request, makeEnv(db)), params: { name } })

  it('POST 新增 201，GET 列出且不含 token；同名 409', async () => {
    expect((await list(send('POST', '/api/backends', input))).status).toBe(201)
    expect((await list(send('POST', '/api/backends', input))).status).toBe(409)

    const text = await (await list(send('GET', '/api/backends'))).text()
    expect(JSON.parse(text).backends).toEqual([
      { name: 'github', url: input.url, enabled: true, created_at: T0, updated_at: T0 },
    ])
    expect(text).not.toContain('token')
  })

  it('POST 內容不合法 → 400 帶說明', async () => {
    const res = await list(send('POST', '/api/backends', { ...input, name: 'A' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'invalid_request', message: expect.any(String) })
  })

  it.each([
    ['別的 Origin', { Origin: 'https://evil.example' }, 403],
    ['不是 JSON 的 Content-Type', { 'Content-Type': 'text/plain' }, 415],
  ])('寫入：%s → 擋下', async (_label, headers, status) => {
    await seedBackend(db, 'github')
    expect((await list(send('POST', '/api/backends', input, headers))).status).toBe(status)
    expect((await item(send('PUT', '/api/backends/github', {}, headers))).status).toBe(status)
  })

  it('body 解析不出來 → 400', async () => {
    const request = new Request(url('/api/backends'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{',
    })
    expect((await list(request)).status).toBe(400)
  })

  it('PUT 編輯：成功、不合法、不存在', async () => {
    await seedBackend(db, 'github')
    const ok = await item(send('PUT', '/api/backends/github', { enabled: false }))
    expect(await ok.json()).toMatchObject({ backend: { name: 'github', enabled: false } })
    expect((await item(send('PUT', '/api/backends/github', { url: 'x' }))).status).toBe(400)
    expect((await item(send('PUT', '/api/backends/nope', {}), 'nope')).status).toBe(404)
  })

  it('DELETE：同源才刪；不存在 404', async () => {
    await seedBackend(db, 'github')
    const evil = await item(send('DELETE', '/api/backends/github', undefined, { Origin: 'https://evil.example' }))
    expect(evil.status).toBe(403)
    expect((await item(send('DELETE', '/api/backends/github'))).status).toBe(200)
    expect((await item(send('DELETE', '/api/backends/github'))).status).toBe(404)
  })

  it('status：逐一回報每個後端，停用的不探測', async () => {
    await seedBackend(db, 'github')
    await seedBackend(db, 'off', { enabled: false })
    const { sent } = stubBackends(() => toolsPage([{ name: 'echo' }]))

    const res = await statusRoute(makeContext(send('GET', '/api/backends/status'), makeEnv(db)))

    expect(await res.json()).toEqual({
      backends: [
        { name: 'github', state: 'online', enabled: true, latency_ms: 0, tool_count: 1, host: 'adapter.example.com', checked_at: T0 },
        { name: 'off', state: 'disabled', enabled: false, latency_ms: 0, tool_count: null, host: 'adapter.example.com', checked_at: T0 },
      ],
    })
    expect(sent).toHaveLength(1)
  })
})
