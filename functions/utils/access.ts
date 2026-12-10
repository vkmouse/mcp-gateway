import { createRemoteJWKSet, jwtVerify } from 'jose'
import type { Env } from '../types'
import { ConfigError } from './errors'

/**
 * 驗證 Cloudflare Access 簽發的 Cf-Access-Jwt-Assertion（簽章、aud、iss、效期）。
 * 成功回傳 payload 的 common_name（Service Token 的識別值）；驗不過回 null。
 */
export async function verifyAccessAssertion(env: Env, assertion: string): Promise<string | null> {
  const teamDomain = (env.ACCESS_TEAM_DOMAIN ?? '').trim().replace(/\/+$/, '')
  const audience = (env.ACCESS_AUD ?? '').trim()
  if (!teamDomain.startsWith('https://') || !audience) {
    throw new ConfigError('ACCESS_TEAM_DOMAIN（含 https://）或 ACCESS_AUD 未設定')
  }
  try {
    const jwks = createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`))
    const { payload } = await jwtVerify(assertion, jwks, { issuer: teamDomain, audience })
    return typeof payload.common_name === 'string' && payload.common_name ? payload.common_name : null
  } catch {
    return null
  }
}
