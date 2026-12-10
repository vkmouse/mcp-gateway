import { MAX_SMALL_BODY_BYTES } from './constants'

const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }

export function jsonResponse(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  const h = new Headers(headers)
  h.set('Content-Type', 'application/json')
  for (const [k, v] of Object.entries(NO_STORE)) h.set(k, v)
  return new Response(JSON.stringify(body), { status, headers: h })
}

export function oauthError(status: number, code: string, description: string): Response {
  return jsonResponse({ error: code, error_description: description }, status)
}

/** 只留 RFC 3986 的 unreserved 字元，其餘一律百分比編碼。 */
export function pct(s: string): string {
  let out = ''
  for (const b of new TextEncoder().encode(s)) {
    const c = String.fromCharCode(b)
    out += /[A-Za-z0-9\-._~]/.test(c) ? c : '%' + b.toString(16).toUpperCase().padStart(2, '0')
  }
  return out
}

export function buildRedirect(redirectUri: string, params: Array<[string, string]>): string {
  const sep = redirectUri.includes('?') ? '&' : '?'
  return redirectUri + sep + params.map(([k, v]) => `${k}=${pct(v)}`).join('&')
}

/**
 * 授權回應導回 client 的網址：依序帶 params、state（client 有給才帶）、iss（RFC 9207，一律帶在最後）。
 * 授權錯誤、核准、拒絕三種情況都走這裡，確保規則只有一份。
 */
export function buildAuthRedirect(
  redirectUri: string,
  issuer: string,
  state: string | undefined,
  params: Array<[string, string]>,
): string {
  const all = [...params]
  if (state !== undefined) all.push(['state', state])
  all.push(['iss', issuer])
  return buildRedirect(redirectUri, all)
}

export function redirectResponse(location: string): Response {
  return new Response(null, { status: 302, headers: { Location: location, ...NO_STORE } })
}

export function methodNotAllowed(allow: string): Response {
  return jsonResponse({ error: 'method_not_allowed' }, 405, { Allow: allow })
}

/** 取出 `Authorization: Bearer <token>` 的 token。 */
export function bearerToken(request: Request): string | null {
  const v = request.headers.get('Authorization')
  if (!v) return null
  const i = v.indexOf(' ')
  if (i === -1 || v.slice(0, i).toLowerCase() !== 'bearer') return null
  const t = v.slice(i + 1).trim()
  return t === '' ? null : t
}

/** 讀 body 文字；超過上限回 null。 */
export async function readLimitedText(request: Request, maxBytes: number): Promise<string | null> {
  const declared = Number(request.headers.get('Content-Length') ?? '0')
  if (Number.isFinite(declared) && declared > maxBytes) return null
  const text = await request.text()
  return new TextEncoder().encode(text).length > maxBytes ? null : text
}

/** 讀 JSON body（限制大小）；太大、不是 JSON 都回 null。 */
export async function readJsonBody(request: Request, maxBytes = MAX_SMALL_BODY_BYTES): Promise<unknown | null> {
  const text = await readLimitedText(request, maxBytes)
  if (text === null) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** 同源檢查：有 Origin 就必須等於自己的 origin；沒有 Origin 的（非瀏覽器）放行。 */
export function sameOriginOk(request: Request, issuer: string): boolean {
  const origin = request.headers.get('Origin')
  return origin === null || origin === issuer
}

export function corsOpen(response: Response): Response {
  response.headers.set('Access-Control-Allow-Origin', '*')
  return response
}
