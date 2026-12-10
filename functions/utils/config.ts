import type { Env } from '../types'
import { LOOPBACK_HOSTNAMES } from './constants'
import { ConfigError } from './errors'

export const MIN_BACKEND_TOKEN_KEY = 32

export interface Config {
  issuer: string
  backendTokenKey: string
  toolsFreshMs: number
  backendTimeoutMs: number
}

/** OAuth 的 issuer：PUBLIC_URL（要格式單純的 origin），沒設就用請求的 origin。 */
export function getIssuer(env: Pick<Env, 'PUBLIC_URL'>, request: Request): string {
  const configured = env.PUBLIC_URL?.trim().replace(/\/+$/, '')
  if (!configured) return new URL(request.url).origin
  let u: URL
  try {
    u = new URL(configured)
  } catch {
    throw new ConfigError(`PUBLIC_URL 不合法：${configured}`)
  }
  const loopback = LOOPBACK_HOSTNAMES.includes(u.hostname)
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) {
    throw new ConfigError('PUBLIC_URL 必須是 https（本機 loopback 可用 http）')
  }
  if (u.pathname !== '/' || u.search !== '' || u.hash !== '') {
    throw new ConfigError('PUBLIC_URL 只能是網域，不可帶路徑、query 或 #')
  }
  return u.origin
}

function nonNegativeInt(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw.trim() === '') return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 0) throw new ConfigError(`${name} 必須是非負整數`)
  return n
}

export function loadConfig(env: Env, request: Request): Config {
  const backendTokenKey = (env.BACKEND_TOKEN_KEY ?? '').trim()
  if (backendTokenKey.length < MIN_BACKEND_TOKEN_KEY) {
    throw new ConfigError(`BACKEND_TOKEN_KEY 未設定或太短（至少 ${MIN_BACKEND_TOKEN_KEY} 字元）`)
  }
  return {
    issuer: getIssuer(env, request),
    backendTokenKey,
    toolsFreshMs: nonNegativeInt(env.TOOLS_CACHE_FRESH_MS, 300_000, 'TOOLS_CACHE_FRESH_MS'),
    backendTimeoutMs: nonNegativeInt(env.BACKEND_TIMEOUT_MS, 300_000, 'BACKEND_TIMEOUT_MS'),
  }
}
