import { vi } from 'vitest'

/** gateway 送給後端的一個請求，供測試檢查。 */
export interface SentRequest {
  url: string
  method: string
  headers: Headers
  body: string
  redirect: RequestInit['redirect']
  signal: AbortSignal | null | undefined
}

/**
 * 取代全域 fetch，模擬後端（可以靠 sent.url 分辨是哪個後端）。handler 回傳 Response，或丟出例外來模擬連線失敗。
 * 測試結束後 vitest 設定的 unstubGlobals 會自動還原。
 */
export function stubBackends(handler: (sent: SentRequest, index: number) => Response | Promise<Response>) {
  const sent: SentRequest[] = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request: SentRequest = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? init.body : '',
      redirect: init?.redirect,
      signal: init?.signal,
    }
    sent.push(request)
    return handler(request, sent.length - 1)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { sent, fetchMock }
}

/** 後端回的一般 JSON 回應。 */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** 後端回的 SSE 回應；events 是已經組好的文字區塊。 */
export function sseResponse(...events: string[]): Response {
  return new Response(events.join(''), { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

/** 一頁 tools/list 的 JSON-RPC 回應。 */
export function toolsPage(tools: unknown[], nextCursor?: string): Response {
  return jsonResponse({ jsonrpc: '2.0', id: 'x', result: { tools, ...(nextCursor ? { nextCursor } : {}) } })
}

/** 一則 SSE 事件。 */
export const sseEvent = (data: unknown): string => `event: message\ndata: ${JSON.stringify(data)}\n\n`

export const timeoutError = (): Error => Object.assign(new Error('timed out'), { name: 'TimeoutError' })
export const abortError = (): Error => Object.assign(new Error('aborted'), { name: 'AbortError' })

/** 讓 fetch 一直等到被 AbortSignal 中止，用來測逾時的接線。 */
export function hangUntilAborted(sent: SentRequest): Promise<Response> {
  return new Promise((_, reject) => {
    sent.signal?.addEventListener('abort', () => reject(sent.signal?.reason))
  })
}
