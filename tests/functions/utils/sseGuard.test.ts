import { describe, expect, it, vi } from 'vitest'

import { guardSse } from '@functions/utils/sseGuard'

const encoder = new TextEncoder()

/** 依序送出 chunks；之後若有 failure 就讓串流出錯，否則正常結束。 */
function sseResponse(chunks: string[], failure?: Error, onCancel?: () => void): Response {
  let i = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < chunks.length) {
        controller.enqueue(encoder.encode(chunks[i++]!))
      } else if (failure) {
        controller.error(failure)
      } else {
        controller.close()
      }
    },
    cancel() {
      onCancel?.()
    },
  })
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream', 'X-Test': '1' } })
}

const finalEvent = (id: number | string) => `event: message\ndata: {"jsonrpc":"2.0","id":${JSON.stringify(id)},"result":{}}\n\n`
const progressEvent = 'event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\n'
const timeoutError = () => Object.assign(new Error('timeout'), { name: 'TimeoutError' })
const fallback = vi.fn(async (timedOut: boolean) => JSON.stringify({ fallback: true, timedOut }))

describe('guardSse', () => {
  it('串流有送出最終結果時，原樣轉送，不補內容', async () => {
    fallback.mockClear()
    const res = guardSse(sseResponse([progressEvent, finalEvent(1)]), 1, fallback)
    expect(await res.text()).toBe(progressEvent + finalEvent(1))
    expect(fallback).not.toHaveBeenCalled()
  })

  it('串流在最終結果前正常結束，補上一則 fallback 結果', async () => {
    fallback.mockClear()
    const text = await guardSse(sseResponse([progressEvent]), 1, fallback).text()
    expect(text.startsWith(progressEvent)).toBe(true)
    expect(text).toContain('event: message\ndata: {"fallback":true,"timedOut":false}')
    expect(fallback).toHaveBeenCalledWith(false)
  })

  it('串流中途出錯，補上 fallback（不是逾時）', async () => {
    fallback.mockClear()
    const text = await guardSse(sseResponse([progressEvent], new Error('reset')), 1, fallback).text()
    expect(text).toContain('"fallback":true,"timedOut":false')
  })

  it('串流因逾時（TimeoutError）而斷，fallback 會收到 timedOut = true', async () => {
    fallback.mockClear()
    const text = await guardSse(sseResponse([progressEvent], timeoutError()), 1, fallback).text()
    expect(text).toContain('"timedOut":true')
    expect(fallback).toHaveBeenCalledWith(true)
  })

  it('補上的事件前面會先加空行，結束可能只送到一半的事件', async () => {
    const half = 'event: message\ndata: {"jsonrpc":'
    const text = await guardSse(sseResponse([half]), 1, fallback).text()
    expect(text).toBe(`${half}\n\nevent: message\ndata: {"fallback":true,"timedOut":false}\n\n`)
  })

  it('最終結果被切在兩個 chunk 之間也認得出來', async () => {
    fallback.mockClear()
    const ev = finalEvent(1)
    const res = guardSse(sseResponse([ev.slice(0, 20), ev.slice(20)]), 1, fallback)
    expect(await res.text()).toBe(ev)
    expect(fallback).not.toHaveBeenCalled()
  })

  it('支援 CRLF 的事件分隔', async () => {
    fallback.mockClear()
    const ev = 'event: message\r\ndata: {"jsonrpc":"2.0","id":1,"result":{}}\r\n\r\n'
    expect(await guardSse(sseResponse([ev]), 1, fallback).text()).toBe(ev)
    expect(fallback).not.toHaveBeenCalled()
  })

  it('別人的 id 或沒有 result / error 的通知，不算最終結果', async () => {
    fallback.mockClear()
    const text = await guardSse(sseResponse([finalEvent(2), progressEvent]), 1, fallback).text()
    expect(text).toContain('"fallback":true')
  })

  it('data 不是合法 JSON，或事件只有註解（keep-alive）時，不算最終結果也不會出錯', async () => {
    fallback.mockClear()
    const text = await guardSse(sseResponse([': keep-alive\n\n', 'data: {oops\n\n']), 1, fallback).text()
    expect(text).toContain('"fallback":true')
  })

  it('id 為字串時也能比對', async () => {
    fallback.mockClear()
    await guardSse(sseResponse([finalEvent('abc')]), 'abc', fallback).text()
    expect(fallback).not.toHaveBeenCalled()
  })

  it('error 回應也算最終結果', async () => {
    fallback.mockClear()
    const ev = 'data: {"jsonrpc":"2.0","id":1,"error":{"code":-1,"message":"x"}}\n\n'
    await guardSse(sseResponse([ev]), 1, fallback).text()
    expect(fallback).not.toHaveBeenCalled()
  })

  it('保留上游的狀態碼與標頭', () => {
    const res = guardSse(sseResponse([]), 1, fallback)
    expect(res.status).toBe(200)
    expect(res.headers.get('X-Test')).toBe('1')
  })

  it('沒有 body 時原樣回傳上游的 Response', () => {
    const upstream = new Response(null, { status: 204 })
    expect(guardSse(upstream, 1, fallback)).toBe(upstream)
  })

  it('client 取消讀取時，也把上游一併取消', async () => {
    const onCancel = vi.fn()
    const res = guardSse(sseResponse([progressEvent, progressEvent], undefined, onCancel), 1, fallback)
    const reader = res.body!.getReader()
    await reader.read()
    await reader.cancel()
    expect(onCancel).toHaveBeenCalled()
  })
})
