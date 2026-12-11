import * as oauthAccessTokenRepository from '../repositories/oauthAccessTokenRepository'
import * as oauthClientRepository from '../repositories/oauthClientRepository'
import type { OAuthClientRow } from '../repositories/oauthClientRepository'
import * as oauthCodeRepository from '../repositories/oauthCodeRepository'
import * as oauthPendingRepository from '../repositories/oauthPendingRepository'
import * as oauthRefreshTokenRepository from '../repositories/oauthRefreshTokenRepository'
import { MAX_CLIENT_NAME_LENGTH, MAX_CLIENTS, MAX_REDIRECT_URIS, now } from '../utils/constants'
import { OAuthError } from '../utils/errors'
import { redirectAllowed } from '../utils/redirects'
import { isRecord } from '../utils/validation'

export interface ClientRecord {
  client_id: string
  client_name: string
  redirect_uris: string[]
  created_at: number
}

function toRecord(row: OAuthClientRow): ClientRecord {
  let uris: string[] = []
  try {
    const v: unknown = JSON.parse(row.redirect_uris)
    if (Array.isArray(v)) uris = v.filter((x): x is string => typeof x === 'string')
  } catch {
    // 壞掉的資料視為沒有任何 redirect_uri，之後的授權一律失敗
  }
  return { client_id: row.client_id, client_name: row.client_name, redirect_uris: uris, created_at: row.created_at }
}

export async function getClient(db: D1Database, clientId: string): Promise<ClientRecord | null> {
  const row = await oauthClientRepository.findOAuthClientById(db, clientId)
  return row ? toRecord(row) : null
}

/** 管理介面的客戶端清單：目前授權仍有效的 client。 */
export async function listClients(db: D1Database) {
  const rows = await oauthClientRepository.listActiveOAuthClients(db, now())
  return rows.map((row) => ({
    client_id: row.client_id,
    client_name: row.client_name,
    redirect_uri: toRecord(row).redirect_uris[0] ?? '',
    last_issued_at: row.last_issued_at,
  }))
}

/** 名稱裡的控制字元一律去掉，註冊與改名共用。 */
const stripControlChars = (name: string) => name.replace(/[\u0000-\u001f\u007f]/g, '')

export type RenameClientResult =
  | { kind: 'ok'; client: Awaited<ReturnType<typeof listClients>>[number] }
  | { kind: 'invalid'; message: string }
  | { kind: 'not_found' }

/** 管理介面改名。太長不截斷而是拒絕，避免使用者以為存了完整名稱。 */
export async function renameClient(db: D1Database, clientId: string, input: unknown): Promise<RenameClientResult> {
  const raw = isRecord(input) && typeof input.client_name === 'string' ? input.client_name : ''
  const name = stripControlChars(raw).trim()
  if (name === '') return { kind: 'invalid', message: '名稱不能是空的。' }
  if (name.length > MAX_CLIENT_NAME_LENGTH) {
    return { kind: 'invalid', message: `名稱最多 ${MAX_CLIENT_NAME_LENGTH} 個字。` }
  }
  const client = (await listClients(db)).find((c) => c.client_id === clientId)
  if (!client) return { kind: 'not_found' }
  await oauthClientRepository.updateOAuthClientName(db, clientId, name)
  return { kind: 'ok', client: { ...client, client_name: name } }
}

/**
 * 解除綁定：這個 client 的 token、授權碼、待核准請求全部刪掉，立即失效。
 * 保留註冊資料，改過的名稱不會消失；要再使用必須重新授權。
 */
export async function unbindClient(db: D1Database, clientId: string): Promise<boolean> {
  if (!(await oauthClientRepository.findOAuthClientById(db, clientId))) return false
  await db.batch([
    // 要靠 refresh token 表找 family，必須排在刪 refresh token 之前
    oauthAccessTokenRepository.buildDeleteOAuthAccessTokensByClientStatement(db, clientId),
    oauthRefreshTokenRepository.buildDeleteOAuthRefreshTokensByClientStatement(db, clientId),
    oauthCodeRepository.buildDeleteOAuthCodesByClientStatement(db, clientId),
    oauthPendingRepository.buildDeleteOAuthPendingByClientStatement(db, clientId),
  ])
  console.log(`[oauth] 解除綁定 client（${clientId}）`)
  return true
}

/** 動態註冊（RFC 7591）。 */
export async function registerClient(
  db: D1Database,
  redirectUris: string[],
  clientName: string | undefined,
): Promise<ClientRecord> {
  if (redirectUris.length === 0 || redirectUris.length > MAX_REDIRECT_URIS) {
    throw new OAuthError('invalid_redirect_uri', `redirect_uris must contain 1 to ${MAX_REDIRECT_URIS} entries`)
  }
  if (redirectUris.some((u) => !redirectAllowed(u))) {
    throw new OAuthError('invalid_redirect_uri', 'redirect_uri is not allowed by this server')
  }
  const cleaned = stripControlChars(clientName ?? '').slice(0, MAX_CLIENT_NAME_LENGTH).trim()
  const name = cleaned === '' ? 'MCP client' : cleaned

  const t = now()
  const total = await oauthClientRepository.countOAuthClients(db)
  if (total >= MAX_CLIENTS) {
    // 先回收「沒有任何有效 refresh token」的舊 client，最舊的先走
    const excess = total - MAX_CLIENTS + 1
    await oauthClientRepository.deleteReclaimableOAuthClients(db, t, excess)
    if ((await oauthClientRepository.countOAuthClients(db)) >= MAX_CLIENTS) {
      throw new OAuthError('temporarily_unavailable', 'client registry is full', 503)
    }
  }

  const rec: ClientRecord = {
    client_id: crypto.randomUUID(),
    client_name: name,
    redirect_uris: redirectUris,
    created_at: t,
  }
  await oauthClientRepository.insertOAuthClient(db, {
    client_id: rec.client_id,
    client_name: rec.client_name,
    redirect_uris: JSON.stringify(rec.redirect_uris),
    created_at: rec.created_at,
  })
  console.log(`[oauth] 註冊 client：${rec.client_name}（${rec.client_id}）`)
  return rec
}

/** RFC 7591 的註冊回應：只發 public client（沒有 secret，靠 PKCE）。 */
export interface ClientRegistration {
  client_id: string
  client_id_issued_at: number
  client_name: string
  redirect_uris: string[]
  token_endpoint_auth_method: 'none'
  grant_types: string[]
  response_types: string[]
}

/** 驗證註冊用的 JSON（RFC 7591 client metadata），通過就註冊並轉成回應內容。 */
export async function registerFromMetadata(db: D1Database, body: unknown): Promise<ClientRegistration> {
  if (!isRecord(body)) throw new OAuthError('invalid_client_metadata', 'Body must be a JSON object')

  const uris = body.redirect_uris
  if (!Array.isArray(uris) || !uris.every((u): u is string => typeof u === 'string')) {
    throw new OAuthError('invalid_redirect_uri', 'redirect_uris must be an array of strings')
  }
  // token_endpoint_auth_method 不管 client 要什麼，一律回 none（RFC 7591 允許 server 改成自己支援的值）
  const name = typeof body.client_name === 'string' ? body.client_name : undefined

  const rec = await registerClient(db, uris, name)
  return {
    client_id: rec.client_id,
    client_id_issued_at: rec.created_at,
    client_name: rec.client_name,
    redirect_uris: rec.redirect_uris,
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  }
}
