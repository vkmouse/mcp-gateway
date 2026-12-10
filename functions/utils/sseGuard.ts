import { isRecord } from './validation'
import type { RpcId } from './mcpProtocol'

/** 這個 SSE 事件是不是 `id` 的最終 JSON-RPC response。 */
function isFinalResponse(event: string, id: RpcId): boolean {
  const data = event
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice('data:'.length).trimStart())
    .join('\n')
  if (data === '') return false
  try {
    const msg: unknown = JSON.parse(data)
    return isRecord(msg) && msg.id === id && ('result' in msg || 'error' in msg)
  } catch {
    return false
  }
}

/**
 * 包住本地 hub 的 SSE 回應：串流在最終結果之前就斷掉（本地關機、tunnel 中斷、超過逾時）時，
 * 補上一則 `fallback` 的結果，模型才看得到原因，而不是只拿到一個壞掉的連線。
 * client 取消讀取時也把上游一併取消。
 */
export function guardSse(upstream: Response, id: RpcId, fallback: (timedOut: boolean) => Promise<string>): Response {
  if (!upstream.body) return upstream
  const reader = upstream.body.getReader()
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let buffer = ''
  let answered = false
  let timedOut = false

  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (!done) {
          controller.enqueue(value)
          if (!answered) {
            const events = (buffer + decoder.decode(value, { stream: true })).split(/\r?\n\r?\n/)
            buffer = events.pop() ?? ''
            answered = events.some((e) => isFinalResponse(e, id))
          }
          return
        }
      } catch (e) {
        timedOut = e instanceof Error && e.name === 'TimeoutError'
        console.log(`[upstream] 串流中斷：${e instanceof Error ? e.name : 'unknown'}`)
      }
      // 前面的空行用來結束可能只送到一半的事件
      if (!answered) controller.enqueue(encoder.encode(`\n\nevent: message\ndata: ${await fallback(timedOut)}\n\n`))
      controller.close()
    },
    cancel(reason) {
      return reader.cancel(reason)
    },
  })
  return new Response(body, { status: upstream.status, headers: upstream.headers })
}
