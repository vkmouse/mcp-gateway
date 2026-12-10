import type { Env } from '../types'
import { getIssuer } from './config'
import { jsonResponse, readJsonBody, sameOriginOk } from './http'

/**
 * 管理 API 收 JSON body 的共同檢查（沿用核准頁的做法）：只收同源、Content-Type 為 JSON、
 * 大小在上限內且解析得出來的請求，避免別的網站借 cookie 偷偷送出。
 */
export async function readAdminJson(
  request: Request,
  env: Pick<Env, 'PUBLIC_URL'>,
): Promise<{ ok: true; body: unknown } | { ok: false; response: Response }> {
  if (!sameOriginOk(request, getIssuer(env, request))) return { ok: false, response: jsonResponse({ error: 'forbidden' }, 403) }
  if (!(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) {
    return { ok: false, response: jsonResponse({ error: 'invalid_request' }, 415) }
  }
  const body = await readJsonBody(request)
  if (body === null) return { ok: false, response: jsonResponse({ error: 'invalid_request' }, 400) }
  return { ok: true, body }
}
