import { describe, expect, it } from 'vitest'

import { rpcError, rpcResult } from '@functions/utils/jsonRpc'

describe('rpcResult', () => {
  it('回 200 與 JSON-RPC 2.0 的成功格式', async () => {
    const res = rpcResult(7, { ok: true })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ jsonrpc: '2.0', id: 7, result: { ok: true } })
  })

  it('id 可以是字串或 null', async () => {
    expect(await rpcResult('a', {}).json()).toMatchObject({ id: 'a' })
    expect(await rpcResult(null, {}).json()).toMatchObject({ id: null })
  })
})

describe('rpcError', () => {
  it('依參數決定 HTTP 狀態碼，body 帶 code 與 message', async () => {
    const res = rpcError(1, 404, -32601, 'Method not found')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({
      jsonrpc: '2.0',
      id: 1,
      error: { code: -32601, message: 'Method not found' },
    })
  })

  it('有帶 data 才會出現在 error 裡', async () => {
    const body = await rpcError(1, 400, -32022, 'x', { supported: ['a'] }).json()
    expect(body).toMatchObject({ error: { data: { supported: ['a'] } } })
  })
})
