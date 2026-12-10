import type { Env } from '../types'
import { ConfigError, OAuthError } from './errors'
import { jsonResponse, methodNotAllowed, oauthError } from './http'

type Ctx = Parameters<PagesFunction<Env>>[0]
type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'
export type Handler = (ctx: Ctx) => Response | Promise<Response>

/** 依 HTTP method 分派；不支援的 method 回 405，沒接住的例外回 500（細節只進 log）。 */
export function route(handlers: Partial<Record<Method, Handler>>): PagesFunction<Env> {
  return async (ctx) => {
    const handler = handlers[ctx.request.method as Method]
    if (!handler) return methodNotAllowed(Object.keys(handlers).join(', '))
    try {
      return await handler(ctx)
    } catch (e) {
      if (e instanceof ConfigError) {
        console.error(`[config] ${e.message}`)
        return jsonResponse({ error: 'server_misconfigured' }, 500)
      }
      console.error('[error]', e)
      return jsonResponse({ error: 'server_error' }, 500)
    }
  }
}

/** 把 OAuthError 轉成 RFC 6749 的錯誤回應；其他例外交給 route() 處理。 */
export function oauthHandler(fn: Handler): Handler {
  return async (ctx) => {
    try {
      return await fn(ctx)
    } catch (e) {
      if (e instanceof OAuthError) return oauthError(e.status, e.code, e.desc)
      throw e
    }
  }
}
