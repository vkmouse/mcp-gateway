import { beginAuthorization, decide } from '@functions/services/oauthAuthorizationService'
import { registerClient, type ClientRecord } from '@functions/services/oauthClientService'
import { exchangeCode, type TokenResponse } from '@functions/services/oauthTokenService'

import { ISSUER } from './context'
import { makePkce, REDIRECT_URI } from './oauth'

/** 註冊一個 client（預設用 loopback 的 redirect_uri）。 */
export function newClient(db: D1Database, redirectUri: string = REDIRECT_URI): Promise<ClientRecord> {
  return registerClient(db, [redirectUri], 'Test client')
}

/** 走到「待核准」：已通過 /authorize 驗證，還沒按核准。 */
export async function beginPending(
  db: D1Database,
  clientId: string,
  opts: { redirectUri?: string; state?: string } = {},
): Promise<{ requestId: string; verifier: string }> {
  const { verifier, challenge } = makePkce()
  const requestId = await beginAuthorization(
    db,
    {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: opts.redirectUri ?? REDIRECT_URI,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: opts.state,
    },
    ISSUER,
  )
  return { requestId, verifier }
}

/** 走到「管理者按下核准」，回傳授權碼與對應的 PKCE verifier。 */
export async function authorizeClient(
  db: D1Database,
  clientId: string,
  opts: { redirectUri?: string; state?: string } = {},
): Promise<{ code: string; verifier: string; requestId: string }> {
  const { requestId, verifier } = await beginPending(db, clientId, opts)
  const decision = await decide(db, requestId, true)
  if (decision.kind !== 'approved') throw new Error(`測試輔助：核准失敗（${decision.kind}）`)
  return { code: decision.code, verifier, requestId }
}

/** 註冊 → 核准 → 換 token 一次做完，回傳 client 與第一組 token。 */
export async function signIn(db: D1Database): Promise<{ client: ClientRecord; tokens: TokenResponse }> {
  const client = await newClient(db)
  const { code, verifier } = await authorizeClient(db, client.client_id)
  const tokens = await exchangeCode(db, client.client_id, code, REDIRECT_URI, verifier)
  return { client, tokens }
}
