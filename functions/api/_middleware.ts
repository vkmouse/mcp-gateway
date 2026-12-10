import type { Env } from '../types'
import { ACCESS_COOKIE, getCookie } from '../utils/cookie'
import { ConfigError } from '../utils/errors'
import { jsonResponse } from '../utils/http'
import { verifyAppToken } from '../utils/jwt'

/**
 * 不檢查 access_token cookie 的路徑（做法沿用 JaNote：其餘 /api/* 一律要登入）。
 * 這些路徑各自負責自己的驗證，新增 /api 路由時預設就是「要登入」，不會漏擋：
 *   - /api/auth/login   Cloudflare Access 的 Service Token（驗 Cf-Access-Jwt-Assertion）
 *   - /api/auth/refresh refresh_token cookie
 *   - /api/mcp          Cloudflare Access 的 Service Token（驗 Cf-Access-Jwt-Assertion），不走 OAuth
 */
const SKIP_AUTH_PATHS = new Set(['/api/auth/login', '/api/auth/refresh', '/api/mcp'])

/** 套用在 /api/* 全部路徑：不在放行名單的，一律要有效的 access_token cookie。 */
export const onRequest: PagesFunction<Env> = async ({ request, env, next }) => {
  const pathname = new URL(request.url).pathname.replace(/\/+$/, '')
  if (SKIP_AUTH_PATHS.has(pathname)) return next()

  try {
    const token = getCookie(request, ACCESS_COOKIE)
    if (!token || !(await verifyAppToken(env, token, 'access'))) {
      return jsonResponse({ error: 'login_required' }, 401)
    }
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e
    console.error(`[config] ${e.message}`)
    return jsonResponse({ error: 'server_misconfigured' }, 500)
  }
  return next()
}
