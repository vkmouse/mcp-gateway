import type { Config } from '../utils/config'
import { readLimitedText } from '../utils/http'
import { rpcError, rpcResult } from '../utils/jsonRpc'
import { isRecord } from '../utils/validation'
import {
  ERR,
  META_SERVER_INFO,
  SERVER_INFO,
  SUPPORTED_VERSIONS,
  encodeHeaderValue,
  paramHeaders,
  unsupportedVersion,
  validateHeaders,
  validateParamHeaders,
  type RpcId,
} from '../utils/mcpProtocol'
import { guardSse } from '../utils/sseGuard'
import { listAggregatedTools, resolveToolCall } from './aggregatorService'
import { openTarget, postBackend, type BackendFailure } from './backendService'

const MAX_BODY = 8 * 1024 * 1024
const DISCOVER_TTL_MS = 300_000

const serverMeta = { [META_SERVER_INFO]: SERVER_INFO }

type FailureKind = BackendFailure | 'interrupted'

/** 後端連不上時，tools/call 回「結果裡標記為錯誤」，模型才看得到原因並轉告使用者。 */
function failureResult(id: RpcId, kind: FailureKind, backend: string): Response {
  const text: Record<FailureKind, string> = {
    interrupted:
      `The connection to backend "${backend}" was lost before the result arrived. The tool may or may not have run. ` +
      `（和後端「${backend}」的連線在拿到結果前中斷了，工具可能已經執行，也可能沒有。）`,
    offline:
      `Backend "${backend}" is offline, so this tool could not be run. Please try again when it is back online. ` +
      `（後端「${backend}」目前離線，無法執行這個工具，請等它上線後再試。）`,
    timeout:
      `Backend "${backend}" did not finish in time, so the result is unknown. The tool may still be running. ` +
      `（後端「${backend}」沒有在時限內完成，結果未知，工具可能仍在執行。）`,
    auth:
      `The gateway was rejected by backend "${backend}" (token mismatch). This needs to be fixed by the owner. ` +
      `（後端「${backend}」拒絕了 gateway 的 token，需要由擁有者修正設定。）`,
    bad_response:
      `Backend "${backend}" returned an unexpected response. Please try again later. ` +
      `（後端「${backend}」回了無法辨識的內容，請稍後再試。）`,
    token_error:
      `The gateway cannot read the stored token for backend "${backend}". This needs to be fixed by the owner. ` +
      `（gateway 無法讀取後端「${backend}」已儲存的 token，需要由擁有者重新設定。）`,
  }
  return rpcResult(id, {
    resultType: 'complete',
    content: [{ type: 'text', text: text[kind] }],
    isError: true,
  })
}

/** 串流回應要防中途斷線；一般 JSON 回應原樣轉送。 */
function forwardCall(response: Response, id: RpcId, backend: string): Response {
  if (!response.headers.get('Content-Type')?.includes('text/event-stream')) return response
  return guardSse(response, id, (timedOut) => failureResult(id, timedOut ? 'timeout' : 'interrupted', backend).text())
}

async function toolsList(cfg: Config, db: D1Database, id: RpcId): Promise<Response> {
  const { tools, ttlMs } = await listAggregatedTools(cfg, db)
  return rpcResult(id, {
    resultType: 'complete',
    tools,
    ttlMs: Math.max(0, Math.round(ttlMs)),
    cacheScope: 'private',
    _meta: serverMeta,
  })
}

/**
 * 依命名空間把 tools/call 轉給對應的後端：body 的 `params.name` 與 `Mcp-Name` 都換回原始工具名稱，
 * `Mcp-Param-*` 依工具 inputSchema 重新產生（先驗證 client 帶來的與 body 一致）。
 * 後端連不上、逾時、token 被拒是「工具執行失敗」（isError 結果）；只有標頭或參數錯誤才是 JSON-RPC error。
 */
async function toolsCall(
  request: Request,
  cfg: Config,
  db: D1Database,
  msg: Record<string, unknown>,
  id: RpcId,
): Promise<Response> {
  const params = isRecord(msg.params) ? msg.params : {}
  const fullName = String(params.name)

  const route = await resolveToolCall(cfg, db, fullName)
  if (!route) return rpcError(id, 200, ERR.INVALID_PARAMS, `Unknown tool: ${fullName}`)

  const expected = paramHeaders(route.inputSchema, params.arguments)
  const mismatch = validateParamHeaders(request, expected)
  if (mismatch) return rpcError(id, mismatch.status, mismatch.code, mismatch.message, mismatch.data)

  const name = route.backend.name
  const target = await openTarget(cfg, route.backend)
  if (!target) return failureResult(id, 'token_error', name)

  const up = await postBackend(
    target,
    {
      body: JSON.stringify({ ...msg, params: { ...params, name: route.toolName } }),
      method: 'tools/call',
      name: route.toolName,
      extraHeaders: expected.map(([k, v]) => [k, encodeHeaderValue(v)]),
    },
    cfg.backendTimeoutMs,
  )
  return up.ok ? forwardCall(up.response, id, name) : failureResult(id, up.kind, name)
}

/**
 * 處理已通過 Origin 與驗證的 MCP 請求：讀 body、驗 JSON-RPC 格式與協定標頭，再依 method 分派。
 * 只有 2026-07-28：沒有 initialize、session，也不支援 subscriptions/listen（回 404 + -32601）。
 */
export async function handleRequest(request: Request, cfg: Config, db: D1Database): Promise<Response> {
  const text = await readLimitedText(request, MAX_BODY)
  if (text === null) return rpcError(null, 413, ERR.INVALID_REQUEST, 'Request body too large')
  let msg: unknown
  try {
    msg = JSON.parse(text)
  } catch {
    return rpcError(null, 400, ERR.PARSE_ERROR, 'Parse error')
  }
  if (!isRecord(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return rpcError(null, 400, ERR.INVALID_REQUEST, 'Invalid Request')
  }

  const version = request.headers.get('MCP-Protocol-Version')
  if (version !== null && !SUPPORTED_VERSIONS.includes(version)) {
    const f = unsupportedVersion(version)
    const echo = typeof msg.id === 'string' || typeof msg.id === 'number' ? msg.id : null
    return rpcError(echo, f.status, f.code, f.message, f.data)
  }

  // 沒有 id 的是 notification：收下即可
  if (msg.id === undefined) return new Response(null, { status: 202 })
  if (typeof msg.id !== 'string' && typeof msg.id !== 'number') {
    return rpcError(null, 400, ERR.INVALID_REQUEST, 'Invalid Request: id must be a string or number')
  }
  const id: RpcId = msg.id

  const failure = validateHeaders(request, msg)
  if (failure) return rpcError(id, failure.status, failure.code, failure.message, failure.data)

  switch (msg.method) {
    case 'server/discover':
      return rpcResult(id, {
        resultType: 'complete',
        supportedVersions: SUPPORTED_VERSIONS,
        capabilities: { tools: {} },
        ttlMs: DISCOVER_TTL_MS,
        cacheScope: 'private',
        _meta: serverMeta,
      })

    case 'tools/list':
      return toolsList(cfg, db, id)

    case 'tools/call':
      return toolsCall(request, cfg, db, msg, id)

    default:
      return rpcError(id, 404, ERR.METHOD_NOT_FOUND, `Method not found: ${msg.method}`)
  }
}
