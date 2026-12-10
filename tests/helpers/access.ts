import { exportJWK, generateKeyPair, SignJWT } from 'jose'

import type { Env } from '@functions/types'

export const ACCESS_TEAM = 'https://team.cloudflareaccess.com'
export const ACCESS_AUD = 'aud-123'
/** verifyAccessAssertion 取公鑰的網址；測試的假 fetch 靠它分辨「這是在要憑證」。 */
export const ACCESS_CERTS_URL = `${ACCESS_TEAM}/cdn-cgi/access/certs`

/** 一組合法的 Access 相關環境變數。 */
export const accessEnv: Partial<Env> = {
  ACCESS_TEAM_DOMAIN: ACCESS_TEAM,
  ACCESS_AUD,
  APP_JWT_SECRET: 'app-jwt-secret-0123456789-0123456789',
}

let keys: Promise<{ privateKey: CryptoKey; jwks: unknown }> | undefined
const getKeys = () =>
  (keys ??= (async () => {
    const pair = await generateKeyPair('RS256')
    return { privateKey: pair.privateKey, jwks: { keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256' }] } }
  })())

/** 模擬 Cloudflare Access 簽的 Cf-Access-Jwt-Assertion；預設是 Service Token（有 common_name）。 */
export async function signAccessAssertion(
  claims: Record<string, unknown> = { common_name: 'token.access' },
  aud = ACCESS_AUD,
  iss = ACCESS_TEAM,
): Promise<string> {
  const { privateKey } = await getKeys()
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(iss)
    .setAudience(aud)
    .setExpirationTime('5m')
    .sign(privateKey)
}

/** Access 憑證網址（/cdn-cgi/access/certs）該回的內容。 */
export async function accessCerts(): Promise<Response> {
  return Response.json((await getKeys()).jwks)
}
