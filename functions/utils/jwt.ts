import { jwtVerify, SignJWT } from 'jose'
import type { Env } from '../types'
import { ConfigError } from './errors'

export type AppTokenType = 'access' | 'refresh'

export const MIN_APP_JWT_SECRET = 32
export const APP_ACCESS_TTL = 8 * 60 * 60
/** 10 年，等於「不用重新登入」（沿用 JaNote）。 */
export const APP_REFRESH_TTL = 10 * 365 * 24 * 60 * 60

function secretKey(env: Env): Uint8Array {
  const secret = (env.APP_JWT_SECRET ?? '').trim()
  if (secret.length < MIN_APP_JWT_SECRET) {
    throw new ConfigError(`APP_JWT_SECRET 未設定或太短（至少 ${MIN_APP_JWT_SECRET} 字元）`)
  }
  return new TextEncoder().encode(secret)
}

/** 簽發網頁登入用的 token；type 用來避免 refresh token 被當成 access token 使用。 */
export async function signAppToken(env: Env, subject: string, type: AppTokenType): Promise<string> {
  const ttl = type === 'access' ? APP_ACCESS_TTL : APP_REFRESH_TTL
  return new SignJWT({ type })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(subject)
    .setIssuedAt()
    .setExpirationTime(`${ttl}s`)
    .sign(secretKey(env))
}

/** 驗簽章、效期與 type；成功回傳 subject，失敗回 null。 */
export async function verifyAppToken(env: Env, token: string, type: AppTokenType): Promise<string | null> {
  const key = secretKey(env)
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'] })
    return payload.type === type && typeof payload.sub === 'string' ? payload.sub : null
  } catch {
    return null
  }
}
