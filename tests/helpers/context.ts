import type { Env } from '@functions/types'
import type { Config } from '@functions/utils/config'

export const ISSUER = 'https://gateway.test'
export const BACKEND_TOKEN_KEY = 'backend-token-key-0123456789-abcdef'
/** 種子後端的 Bearer token（明文；D1 裡存的是加密後的）。 */
export const BACKEND_TOKEN = 'backend-token-0123456789abcd'

type PagesContext = Parameters<PagesFunction<Env>>[0]

/** 一組合法的環境變數；個別測試用 overrides 蓋掉要測的欄位。 */
export function makeEnv(db: D1Database, overrides: Partial<Env> = {}): Env {
  return {
    DB: db,
    BACKEND_TOKEN_KEY,
    ...overrides,
  }
}

/** 一組合法的 Config（loadConfig 的輸出）；個別測試用 overrides 蓋掉要測的欄位。 */
export function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    issuer: ISSUER,
    backendTokenKey: BACKEND_TOKEN_KEY,
    toolsFreshMs: 300_000,
    backendTimeoutMs: 300_000,
    ...overrides,
  }
}

/** 以 ISSUER 為網域組出完整網址。 */
export const url = (path: string): string => ISSUER + path

/** 組一個 Pages Functions 的 context，只填路由實際會用到的欄位。 */
export function makeContext(request: Request, env: Env): PagesContext {
  return {
    request,
    env,
    params: {},
    data: {},
    functionPath: new URL(request.url).pathname,
    waitUntil: () => {},
    passThroughOnException: () => {},
    next: async () => new Response('next'),
  } as unknown as PagesContext
}

/** 直接呼叫路由檔匯出的 onRequest，不經過任何伺服器。 */
export async function callRoute(handler: PagesFunction<Env>, request: Request, env: Env): Promise<Response> {
  return handler(makeContext(request, env))
}

/** 送 JSON 的 POST 請求。 */
export function jsonPost(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(url(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

/** 送表單的 POST 請求（/token 用）。 */
export function formPost(path: string, fields: Record<string, string>): Request {
  return new Request(url(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  })
}
