import * as oauthAccessTokenRepository from '../repositories/oauthAccessTokenRepository'
import * as oauthCodeRepository from '../repositories/oauthCodeRepository'
import * as oauthRefreshTokenRepository from '../repositories/oauthRefreshTokenRepository'
import { ACCESS_TTL, MAX_TOKEN_LENGTH, REFRESH_ABS, REFRESH_IDLE, REUSE_GRACE, now } from '../utils/constants'
import { randomToken, sha256Hex } from '../utils/crypto'
import { getClient } from './oauthClientService'
import { invalidGrant, OAuthError } from '../utils/errors'
import { resourceOk } from '../utils/oauthMetadata'
import { pkceOk, validVerifier } from '../utils/pkce'

export interface TokenResponse {
  access_token: string
  refresh_token: string
  expires_in: number
}

/** 發一組新的 access + refresh token；順手清掉已過期的資料（Pages 沒有 Cron）。 */
async function issue(
  db: D1Database,
  clientId: string,
  family: string,
  absExpires: number,
  t: number,
): Promise<TokenResponse> {
  const access = randomToken()
  const refresh = randomToken()
  const [accessHash, refreshHash] = await Promise.all([sha256Hex(access), sha256Hex(refresh)])
  await db.batch([
    oauthAccessTokenRepository.buildDeleteExpiredOAuthAccessTokensStatement(db, t),
    oauthRefreshTokenRepository.buildDeleteExpiredOAuthRefreshTokensStatement(db, t),
    oauthAccessTokenRepository.buildInsertOAuthAccessTokenStatement(db, {
      token_hash: accessHash,
      family,
      expires_at: t + ACCESS_TTL,
    }),
    oauthRefreshTokenRepository.buildInsertOAuthRefreshTokenStatement(db, {
      token_hash: refreshHash,
      client_id: clientId,
      family,
      created_at: t,
      idle_expires: Math.min(t + REFRESH_IDLE, absExpires),
      abs_expires: absExpires,
    }),
  ])
  return { access_token: access, refresh_token: refresh, expires_in: ACCESS_TTL }
}

export async function exchangeCode(
  db: D1Database,
  clientId: string,
  code: string,
  redirectUri: string,
  verifier: string,
): Promise<TokenResponse> {
  const t = now()
  // code 一取出就刪除，不論後續驗證成敗
  const rec = await oauthCodeRepository.consumeOAuthCode(db, await sha256Hex(code))
  if (!rec) throw invalidGrant()
  if (!(await getClient(db, clientId))) throw new OAuthError('invalid_client', 'Unknown client')
  if (rec.expires_at <= t || rec.client_id !== clientId || rec.redirect_uri !== redirectUri) {
    throw invalidGrant()
  }
  if (!validVerifier(verifier) || !(await pkceOk(verifier, rec.code_challenge))) throw invalidGrant()

  const resp = await issue(db, clientId, randomToken(), t + REFRESH_ABS, t)
  console.log('[oauth] 已發出 token（授權碼交換）')
  return resp
}

export async function refresh(db: D1Database, clientId: string, refreshToken: string): Promise<TokenResponse> {
  const t = now()
  const key = await sha256Hex(refreshToken)
  const rec = await oauthRefreshTokenRepository.findOAuthRefreshTokenByHash(db, key)
  if (!rec || rec.client_id !== clientId) throw invalidGrant()

  if (rec.idle_expires <= t || rec.abs_expires <= t) {
    await oauthRefreshTokenRepository.deleteOAuthRefreshToken(db, key)
    throw invalidGrant()
  }
  if (rec.used_at !== null) {
    // 很可能是 client 平行重試：只拒絕這次
    if (t - rec.used_at <= REUSE_GRACE) throw invalidGrant()
    // 已用過的 refresh token 又被送來：視為外洩，整條鏈作廢
    await db.batch([
      oauthRefreshTokenRepository.buildDeleteOAuthRefreshTokensByFamilyStatement(db, rec.family),
      oauthAccessTokenRepository.buildDeleteOAuthAccessTokensByFamilyStatement(db, rec.family),
    ])
    console.log('[oauth] 偵測到 refresh token 被重用，已作廢整條授權鏈')
    throw invalidGrant()
  }

  // 原子標記「已使用」：平行請求中只有一個會成功
  if (!(await oauthRefreshTokenRepository.markOAuthRefreshTokenUsed(db, key, t))) throw invalidGrant()
  return issue(db, clientId, rec.family, rec.abs_expires, t)
}

/** 取表單欄位；重複出現的欄位（規格不允許）視為無效。 */
function field(form: URLSearchParams, name: string): string | undefined {
  const all = form.getAll(name)
  if (all.length > 1) throw new OAuthError('invalid_request', `Parameter ${name} must not repeat`)
  return all[0]
}

function required(form: URLSearchParams, name: string): string {
  const v = field(form, name)
  if (v === undefined || v === '') throw new OAuthError('invalid_request', `Missing parameter: ${name}`)
  return v
}

/**
 * 處理 /token 的表單：先驗 resource，再依 grant_type 分派。
 * issuer 以函式傳入：只有請求帶 resource 才需要它，而 getIssuer 在 PUBLIC_URL 設定錯誤時會丟
 * ConfigError，所以不能提早取值，否則沒帶 resource 的請求也會跟著失敗。
 */
export async function grant(db: D1Database, form: URLSearchParams, issuer: () => string): Promise<TokenResponse> {
  const resource = field(form, 'resource')
  if (resource !== undefined && !resourceOk(resource, issuer())) {
    throw new OAuthError('invalid_target', 'Unknown resource')
  }

  const grantType = field(form, 'grant_type')
  if (grantType === 'authorization_code') {
    return exchangeCode(
      db,
      required(form, 'client_id'),
      required(form, 'code'),
      required(form, 'redirect_uri'),
      required(form, 'code_verifier'),
    )
  }
  if (grantType === 'refresh_token') {
    return refresh(db, required(form, 'client_id'), required(form, 'refresh_token'))
  }
  throw new OAuthError('unsupported_grant_type', 'Only authorization_code and refresh_token are supported')
}

/** 驗證 /mcp 的 access token。 */
export async function verifyAccessToken(db: D1Database, token: string): Promise<boolean> {
  if (token === '' || token.length > MAX_TOKEN_LENGTH) return false
  const key = await sha256Hex(token)
  const expiresAt = await oauthAccessTokenRepository.findOAuthAccessTokenExpiresAt(db, key)
  if (expiresAt === null) return false
  if (expiresAt > now()) return true
  await oauthAccessTokenRepository.deleteOAuthAccessToken(db, key)
  return false
}
