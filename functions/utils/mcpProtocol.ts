import { isRecord } from './validation'

/**
 * gateway 全面只講 MCP 2026-07-28（無狀態、沒有 initialize 與 session）：client 側與後端側相同。
 * 其他版本一律回 -32022，不提供舊世代的相容層。
 */
export const PROTOCOL_VERSION = '2026-07-28'
export const SUPPORTED_VERSIONS: readonly string[] = [PROTOCOL_VERSION]

export const META_PROTOCOL_VERSION = 'io.modelcontextprotocol/protocolVersion'
export const META_CLIENT_INFO = 'io.modelcontextprotocol/clientInfo'
export const META_CLIENT_CAPABILITIES = 'io.modelcontextprotocol/clientCapabilities'
export const META_SERVER_INFO = 'io.modelcontextprotocol/serverInfo'

export const SERVER_INFO = { name: 'mcp-gateway', version: '0.1.0' } as const

/** JSON-RPC 與 MCP 規格保留的錯誤碼（-32020 ~ -32099 由 MCP 規格配置）。 */
export const ERR = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  HEADER_MISMATCH: -32020,
  UNSUPPORTED_VERSION: -32022,
} as const

export type RpcId = string | number | null

export interface RpcFailure {
  status: number
  code: number
  message: string
  data?: unknown
}

export function unsupportedVersion(requested: string | null): RpcFailure {
  return {
    status: 400,
    code: ERR.UNSUPPORTED_VERSION,
    message: 'Unsupported protocol version',
    data: { supported: SUPPORTED_VERSIONS, requested },
  }
}

function mismatch(message: string): RpcFailure {
  return { status: 400, code: ERR.HEADER_MISMATCH, message: `Header mismatch: ${message}` }
}

/** 需要 `Mcp-Name` header 的方法，以及它在 params 裡對應的欄位。 */
const NAME_FIELD: Record<string, 'name' | 'uri'> = {
  'tools/call': 'name',
  'prompts/get': 'name',
  'resources/read': 'uri',
}

const SENTINEL_PREFIX = '=?base64?'
const SENTINEL_SUFFIX = '?='

/** Mcp-Name / Mcp-Param-* 的 Base64 哨兵格式：`=?base64?<b64>?=`。不是哨兵格式就原樣回傳；Base64 或 UTF-8 不合法回 null。 */
export function decodeHeaderValue(v: string): string | null {
  if (!(v.startsWith(SENTINEL_PREFIX) && v.endsWith(SENTINEL_SUFFIX))) return v
  try {
    const bin = atob(v.slice(SENTINEL_PREFIX.length, -SENTINEL_SUFFIX.length))
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
  } catch {
    return null
  }
}

/**
 * 標頭值編碼：可安全放進標頭的 ASCII 原樣；含非 ASCII、控制字元、前後空白、空字串，
 * 或本身長得像哨兵格式的值，一律用 Base64 哨兵格式（與 mcp-adapter 的 encode_header_value 相同規則）。
 */
export function encodeHeaderValue(value: string): string {
  let ascii = value !== ''
  for (let i = 0; i < value.length && ascii; i++) {
    const c = value.charCodeAt(i)
    ascii = c >= 0x20 && c <= 0x7e
  }
  const safe =
    ascii &&
    !value.startsWith(' ') &&
    !value.endsWith(' ') &&
    !(value.startsWith(SENTINEL_PREFIX) && value.endsWith(SENTINEL_SUFFIX))
  if (safe) return value
  let bin = ''
  for (const b of new TextEncoder().encode(value)) bin += String.fromCharCode(b)
  return `${SENTINEL_PREFIX}${btoa(bin)}${SENTINEL_SUFFIX}`
}

/** 依 Streamable HTTP 規格驗證請求標頭與 body 一致；通過回 null。 */
export function validateHeaders(request: Request, msg: Record<string, unknown>): RpcFailure | null {
  const version = request.headers.get('MCP-Protocol-Version')
  if (version === null) return mismatch('MCP-Protocol-Version header is missing')
  if (!SUPPORTED_VERSIONS.includes(version)) return unsupportedVersion(version)

  const params = isRecord(msg.params) ? msg.params : {}
  const meta = isRecord(params._meta) ? params._meta : {}
  if (meta[META_PROTOCOL_VERSION] !== version) {
    return mismatch(`MCP-Protocol-Version header '${version}' does not match _meta protocolVersion`)
  }

  const method = request.headers.get('Mcp-Method')
  if (method === null) return mismatch('Mcp-Method header is missing')
  if (method !== msg.method) return mismatch(`Mcp-Method header '${method}' does not match body method`)

  const field = NAME_FIELD[String(msg.method)]
  if (field) {
    const raw = request.headers.get('Mcp-Name')
    if (raw === null) return mismatch('Mcp-Name header is missing')
    const decoded = decodeHeaderValue(raw)
    if (decoded === null) return mismatch('Mcp-Name header is not valid Base64')
    if (decoded !== params[field]) return mismatch(`Mcp-Name header '${decoded}' does not match body ${field}`)
  }
  return null
}

// ---- Mcp-Param-*（工具 inputSchema 的 x-mcp-header）----
// gateway 對 client 是 server：要驗證 client 帶來的標頭與 body 一致。
// gateway 對後端是 client：要依同一份 schema 補上標頭。兩邊共用 paramHeaders。

/** RFC 9110 的 token（`1*tchar`）。 */
const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

/** x-mcp-header 只能標在這幾種型別（規格不允許 number）。type 省略視為不確定、不擋；陣列型別允許 `null`。 */
const PARAM_TYPES: ReadonlySet<unknown> = new Set(['string', 'integer', 'boolean'])
const MAX_SCHEMA_DEPTH = 16

function primitiveType(type: unknown): boolean {
  if (type === undefined) return true
  const list = Array.isArray(type) ? type : [type]
  const rest = list.filter((t) => t !== 'null')
  return rest.length > 0 && rest.every((t) => PARAM_TYPES.has(t))
}

function annotationProblem(schema: unknown, seen: Set<string>, depth: number): string | null {
  if (!isRecord(schema) || !isRecord(schema.properties) || depth > MAX_SCHEMA_DEPTH) return null
  for (const [key, sub] of Object.entries(schema.properties)) {
    if (!isRecord(sub)) continue
    if ('x-mcp-header' in sub) {
      const name = sub['x-mcp-header']
      if (typeof name !== 'string' || !TOKEN.test(name)) {
        return `property '${key}': x-mcp-header must be a non-empty header token`
      }
      const lower = name.toLowerCase()
      if (seen.has(lower)) return `x-mcp-header '${name}' is used more than once`
      seen.add(lower)
      if (!primitiveType(sub.type)) return `property '${key}': x-mcp-header needs a string, integer or boolean type`
    }
    const nested = annotationProblem(sub, seen, depth + 1)
    if (nested !== null) return nested
  }
  return null
}

/**
 * 這個工具定義不合法的原因；合法回 null。規格要求 HTTP client 把不合法的 `x-mcp-header` 定義
 * 從工具清單排除，所以 gateway 在寫入快取前過濾。名稱缺漏的工具也一併視為不合法。
 */
export function toolDefinitionProblem(tool: unknown): string | null {
  if (!isRecord(tool) || typeof tool.name !== 'string' || tool.name === '') return 'tool has no name'
  return annotationProblem(tool.inputSchema, new Set(), 0)
}

function paramText(v: unknown): string | null {
  if (typeof v === 'string') return v
  if (typeof v === 'boolean') return String(v)
  if (typeof v === 'number' && Number.isSafeInteger(v)) return String(v)
  return null
}

function collectParams(schema: unknown, value: unknown, out: Array<[string, string]>): void {
  if (!isRecord(schema) || !isRecord(schema.properties)) return
  for (const [key, sub] of Object.entries(schema.properties)) {
    const v = isRecord(value) ? value[key] : undefined
    const name = isRecord(sub) ? sub['x-mcp-header'] : undefined
    if (typeof name === 'string' && TOKEN.test(name)) {
      const text = paramText(v)
      if (text !== null) out.push([`Mcp-Param-${name}`, text])
    }
    if (isRecord(v)) collectParams(sub, v, out)
  }
}

/**
 * 依工具 `inputSchema` 的 `x-mcp-header` 標註，從呼叫參數取出要鏡射成標頭的值，
 * 回傳 `[標頭名稱, 原始文字]`（尚未編碼）。只沿著 `properties` 走；值不存在或為 null 就略過；
 * 只接受 string、boolean 與整數。
 */
export function paramHeaders(schema: unknown, args: unknown): Array<[string, string]> {
  const out: Array<[string, string]> = []
  collectParams(schema, args, out)
  return out
}

/** 驗證 client 帶來的 `Mcp-Param-*`：body 有值的參數，標頭必須存在且解碼後相等。通過回 null。 */
export function validateParamHeaders(request: Request, expected: Array<[string, string]>): RpcFailure | null {
  for (const [name, text] of expected) {
    const raw = request.headers.get(name)
    if (raw === null) return mismatch(`${name} header is missing`)
    const decoded = decodeHeaderValue(raw)
    if (decoded === null) return mismatch(`${name} header is not valid Base64`)
    if (decoded !== text) return mismatch(`${name} header does not match body`)
  }
  return null
}
