import * as oauthCodeRepository from '../repositories/oauthCodeRepository'
import * as oauthPendingRepository from '../repositories/oauthPendingRepository'
import type { OAuthPendingView } from '../repositories/oauthPendingRepository'
import { MAX_CODES, MAX_PENDING, MAX_STATE_LENGTH, CODE_TTL, PENDING_TTL, now } from '../utils/constants'
import { randomToken, sha256Hex } from '../utils/crypto'
import { getClient } from './oauthClientService'
import { resourceOk } from '../utils/oauthMetadata'
import { validChallenge } from '../utils/pkce'

/** GET /authorize 的 query 參數，全部先收成 optional，由 beginAuthorization 驗證。 */
export interface AuthQuery {
  response_type?: string
  client_id?: string
  redirect_uri?: string
  code_challenge?: string
  code_challenge_method?: string
  state?: string
  resource?: string
}

export type FatalCode = 'unknown_client' | 'bad_redirect' | 'state_too_long' | 'too_many_pending'

/** client_id 或 redirect_uri 不可信時是 fatal：只能顯示錯誤，絕不能重新導向。 */
export class AuthStartError extends Error {
  constructor(
    public readonly detail:
      | { kind: 'fatal'; code: FatalCode }
      | { kind: 'redirect'; redirectUri: string; state: string | undefined; error: string; desc: string },
  ) {
    super(detail.kind === 'fatal' ? detail.code : detail.error)
  }
}

/** 驗證 /authorize 請求，通過就建立一筆待核准的請求，回傳 request_id。 */
export async function beginAuthorization(db: D1Database, q: AuthQuery, issuer: string): Promise<string> {
  const client = q.client_id ? await getClient(db, q.client_id) : null
  if (!client) throw new AuthStartError({ kind: 'fatal', code: 'unknown_client' })
  const redirectUri = q.redirect_uri
  if (!redirectUri || !client.redirect_uris.includes(redirectUri)) {
    throw new AuthStartError({ kind: 'fatal', code: 'bad_redirect' })
  }

  const fail = (error: string, desc: string): never => {
    throw new AuthStartError({ kind: 'redirect', redirectUri, state: q.state, error, desc })
  }

  if (q.response_type !== 'code') fail('unsupported_response_type', 'Only response_type=code is supported')
  if (!q.code_challenge || !validChallenge(q.code_challenge)) {
    fail('invalid_request', 'A valid S256 code_challenge is required')
  }
  if (q.code_challenge_method !== 'S256') fail('invalid_request', 'code_challenge_method must be S256')
  if (q.resource !== undefined && !resourceOk(q.resource, issuer)) fail('invalid_target', 'Unknown resource')
  if (q.state !== undefined && q.state.length > MAX_STATE_LENGTH) {
    throw new AuthStartError({ kind: 'fatal', code: 'state_too_long' })
  }

  const t = now()
  await oauthPendingRepository.deleteExpiredOAuthPending(db, t)
  if ((await oauthPendingRepository.countOAuthPending(db)) >= MAX_PENDING) {
    throw new AuthStartError({ kind: 'fatal', code: 'too_many_pending' })
  }

  const id = randomToken()
  await oauthPendingRepository.insertOAuthPending(db, {
    request_id: id,
    client_id: client.client_id,
    redirect_uri: redirectUri,
    state: q.state ?? null,
    code_challenge: q.code_challenge!,
    expires_at: t + PENDING_TTL,
  })
  return id
}

export type PendingView = OAuthPendingView

/** 核准頁要顯示的資訊；請求不存在或已過期就回 null。 */
export async function pendingView(db: D1Database, requestId: string): Promise<PendingView | null> {
  return oauthPendingRepository.findOAuthPendingView(db, requestId, now())
}

export type Decision =
  | { kind: 'approved'; redirectUri: string; state: string | undefined; code: string }
  | { kind: 'denied'; redirectUri: string; state: string | undefined }
  | { kind: 'gone' }

/** 處理核准頁送出的結果。呼叫者是否登入由 api/_middleware.ts 把關。 */
export async function decide(
  db: D1Database,
  requestId: string,
  approve: boolean,
): Promise<Decision> {
  const t = now()
  if (!(await oauthPendingRepository.existsActiveOAuthPending(db, requestId, t))) return { kind: 'gone' }

  // 一次性消耗：同時有多個請求時只會有一個拿到資料
  const consume = () => oauthPendingRepository.consumeOAuthPending(db, requestId)

  if (!approve) {
    const p = await consume()
    if (!p) return { kind: 'gone' }
    console.log('[oauth] 已拒絕授權')
    return { kind: 'denied', redirectUri: p.redirect_uri, state: p.state ?? undefined }
  }

  const p = await consume()
  if (!p) return { kind: 'gone' }

  await oauthCodeRepository.deleteExpiredOAuthCodes(db, t)
  if ((await oauthCodeRepository.countOAuthCodes(db)) >= MAX_CODES) return { kind: 'gone' }

  const code = randomToken()
  await oauthCodeRepository.insertOAuthCode(db, {
    code_hash: await sha256Hex(code),
    client_id: p.client_id,
    redirect_uri: p.redirect_uri,
    code_challenge: p.code_challenge,
    expires_at: t + CODE_TTL,
  })
  console.log('[oauth] 已核准授權')
  return { kind: 'approved', redirectUri: p.redirect_uri, state: p.state ?? undefined, code }
}
