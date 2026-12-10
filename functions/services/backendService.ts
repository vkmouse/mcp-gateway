import type { BackendRow } from '../repositories/backendRepository'
import type { Config } from '../utils/config'
import { decryptSecret } from '../utils/crypto'
import {
  META_CLIENT_CAPABILITIES,
  META_CLIENT_INFO,
  META_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  SERVER_INFO,
  encodeHeaderValue,
  toolDefinitionProblem,
} from '../utils/mcpProtocol'
import { isRecord } from '../utils/validation'

/**
 * offline：連不上後端；timeout：連上了但超過等待時間（含 Cloudflare 的 504 / 524）；
 * auth：token 被後端拒絕；bad_response：回的不是 MCP；
 * token_error：D1 裡存的 token 解不開（BACKEND_TOKEN_KEY 換過或資料毀損），請求根本沒送出。
 */
export type BackendFailure = 'offline' | 'timeout' | 'auth' | 'bad_response' | 'token_error'

export type BackendResult =
  | { ok: true; response: Response }
  | { ok: false; kind: BackendFailure; detail: string }

/** 解開 token 之後、可以直接呼叫的後端。 */
export interface BackendTarget {
  name: string
  url: string
  token: string
}

export interface BackendRequest {
  /** 要送出的 JSON-RPC body（文字）。 */
  body: string
  method: string
  /** `Mcp-Name` header 的原始值（會依規格編碼）。 */
  name?: string | null
  /** 已編碼好的 `Mcp-Param-*` headers。 */
  extraHeaders?: Array<[string, string]>
}

/** tools/list 最多翻幾頁。 */
const MAX_TOOL_PAGES = 20

/** 用 BACKEND_TOKEN_KEY 解開後端的 token；解不開回 null。 */
export async function openTarget(cfg: Config, row: BackendRow): Promise<BackendTarget | null> {
  const token = await decryptSecret(row.token_enc, cfg.backendTokenKey)
  if (token === null) {
    console.log(`[backend:${row.name}] token 解密失敗（BACKEND_TOKEN_KEY 不符或資料毀損）`)
    return null
  }
  return { name: row.name, url: row.url, token }
}

function looksLikeJsonRpc(text: string): boolean {
  try {
    const v: unknown = JSON.parse(text)
    return typeof v === 'object' && v !== null && (v as { jsonrpc?: unknown }).jsonrpc === '2.0'
  } catch {
    return false
  }
}

function statusFailure(status: number): BackendFailure {
  if (status === 504 || status === 524) return 'timeout'
  return status >= 500 ? 'offline' : 'bad_response'
}

/**
 * 以 Bearer token 呼叫後端的 MCP endpoint（只講 2026-07-28）。
 * 成功（含 JSON-RPC 錯誤）回傳可直接轉給 client 的 Response；
 * 連不上、逾時、被拒或回應不是 MCP，分類成 BackendFailure，由呼叫端轉成 client 看得懂的訊息。
 */
export async function postBackend(target: BackendTarget, req: BackendRequest, timeoutMs: number): Promise<BackendResult> {
  const headers = new Headers({
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: `Bearer ${target.token}`,
    'MCP-Protocol-Version': PROTOCOL_VERSION,
    'Mcp-Method': req.method,
  })
  if (req.name) headers.set('Mcp-Name', encodeHeaderValue(req.name))
  for (const [k, v] of req.extraHeaders ?? []) headers.append(k, v)

  let r: Response
  try {
    r = await fetch(target.url, {
      method: 'POST',
      headers,
      body: req.body,
      // 不跟著轉址：避免把 token 帶去別的網址（例如 Access 的登入頁）
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
    return { ok: false, kind: timedOut ? 'timeout' : 'offline', detail: e instanceof Error ? e.name : 'fetch failed' }
  }

  const type = r.headers.get('Content-Type') ?? ''
  const passthrough = (body: BodyInit | null): Response =>
    new Response(body, {
      status: r.status,
      headers: {
        'Content-Type': type.includes('text/event-stream') ? 'text/event-stream' : 'application/json',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
      },
    })

  if (r.ok && (type.includes('application/json') || type.includes('text/event-stream'))) {
    return { ok: true, response: passthrough(r.body) }
  }
  if (r.status === 401 || r.status === 403) {
    await r.body?.cancel()
    return { ok: false, kind: 'auth', detail: `HTTP ${r.status}` }
  }
  if (!r.ok && type.includes('application/json')) {
    // 後端自己回的 JSON-RPC 錯誤（例如 400 HeaderMismatch）：原樣轉給 client
    const text = await r.text()
    if (looksLikeJsonRpc(text)) return { ok: true, response: passthrough(text) }
    return { ok: false, kind: statusFailure(r.status), detail: `HTTP ${r.status}` }
  }
  await r.body?.cancel()
  // 5xx（含 Cloudflare 的 52x、tunnel 沒連上的 530）視為後端不在線；504 / 524 是等太久
  return { ok: false, kind: statusFailure(r.status), detail: `HTTP ${r.status}` }
}

/**
 * 讀出回應裡最後的 JSON-RPC 訊息：一般 JSON 直接解析；SSE 取最後一個帶 result 或 error 的事件
 * （mcp-adapter 在 client 的 Accept 含 text/event-stream 時，連 tools/list 也用 SSE 回）。讀不出來回 null。
 */
export async function readRpcMessage(response: Response): Promise<Record<string, unknown> | null> {
  let text: string
  try {
    text = await response.text()
  } catch {
    return null
  }
  const parse = (s: string): Record<string, unknown> | null => {
    try {
      const v: unknown = JSON.parse(s)
      return isRecord(v) ? v : null
    } catch {
      return null
    }
  }
  if (!(response.headers.get('Content-Type') ?? '').includes('text/event-stream')) return parse(text)

  let last: Record<string, unknown> | null = null
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice('data:'.length).trimStart())
      .join('\n')
    const msg = data === '' ? null : parse(data)
    if (msg && ('result' in msg || 'error' in msg)) last = msg
  }
  return last
}

/** gateway 自己向後端要工具清單的 tools/list 請求內容。 */
export function toolsListBody(id: string, cursor?: string): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    id,
    method: 'tools/list',
    params: {
      ...(cursor ? { cursor } : {}),
      _meta: {
        [META_PROTOCOL_VERSION]: PROTOCOL_VERSION,
        [META_CLIENT_INFO]: SERVER_INFO,
        [META_CLIENT_CAPABILITIES]: {},
      },
    },
  })
}

/**
 * 向後端取完整的工具清單（跟著 nextCursor，最多 MAX_TOOL_PAGES 頁）。不合法的工具定義
 * （名稱缺漏、`x-mcp-header` 標註不合規格）在這裡排除並記 log。失敗回 null。
 */
export async function fetchBackendTools(target: BackendTarget, timeoutMs: number): Promise<unknown[] | null> {
  const tag = `[backend:${target.name}]`
  const all: unknown[] = []
  let cursor: string | undefined
  for (let page = 0; page < MAX_TOOL_PAGES; page++) {
    const up = await postBackend(target, { body: toolsListBody(`gateway-tools-list-${page}`, cursor), method: 'tools/list' }, timeoutMs)
    if (!up.ok) {
      console.log(`${tag} tools/list 失敗：${up.kind}（${up.detail}）`)
      return null
    }
    const msg = await readRpcMessage(up.response)
    const result = msg && isRecord(msg.result) ? msg.result : null
    if (!result || !Array.isArray(result.tools)) {
      console.log(`${tag} tools/list 回應沒有 tools 陣列`)
      return null
    }
    all.push(...result.tools)
    if (typeof result.nextCursor === 'string' && result.nextCursor !== '') cursor = result.nextCursor
    else return filterTools(tag, all)
  }
  console.log(`${tag} tools/list 超過 ${MAX_TOOL_PAGES} 頁，只取前面的部分`)
  return filterTools(tag, all)
}

function filterTools(tag: string, tools: unknown[]): unknown[] {
  return tools.filter((tool) => {
    const problem = toolDefinitionProblem(tool)
    if (problem !== null) {
      const name = isRecord(tool) && typeof tool.name === 'string' ? tool.name : '(no name)'
      console.log(`${tag} 排除不合法的工具 ${name}：${problem}`)
    }
    return problem === null
  })
}
