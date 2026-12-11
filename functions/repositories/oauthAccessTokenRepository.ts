export interface InsertOAuthAccessTokenInput {
  /** access token 明文的 SHA-256；明文不落地。 */
  token_hash: string
  /** 同一條授權鏈（經 refresh 串起來的所有 token）共用的識別。 */
  family: string
  /** Unix 時間戳，單位：秒。 */
  expires_at: number
}

/** 只組出 statement 不執行，供發 token 時跟其他表一起放進 db.batch() 交易。 */
export function buildDeleteExpiredOAuthAccessTokensStatement(
  db: D1Database,
  now: number,
): D1PreparedStatement {
  return db.prepare('DELETE FROM oauth_access_tokens WHERE expires_at <= ?').bind(now)
}

export function buildInsertOAuthAccessTokenStatement(
  db: D1Database,
  input: InsertOAuthAccessTokenInput,
): D1PreparedStatement {
  return db
    .prepare('INSERT INTO oauth_access_tokens (token_hash, family, expires_at) VALUES (?, ?, ?)')
    .bind(input.token_hash, input.family, input.expires_at)
}

/** 作廢整條授權鏈時用，跟 refresh token 的同名操作放進同一個 db.batch()。 */
export function buildDeleteOAuthAccessTokensByFamilyStatement(
  db: D1Database,
  family: string,
): D1PreparedStatement {
  return db.prepare('DELETE FROM oauth_access_tokens WHERE family = ?').bind(family)
}

/** 查不到回傳 null；否則回傳到期時間（Unix 秒）。 */
export async function findOAuthAccessTokenExpiresAt(
  db: D1Database,
  tokenHash: string,
): Promise<number | null> {
  const row = await db
    .prepare('SELECT expires_at FROM oauth_access_tokens WHERE token_hash = ?')
    .bind(tokenHash)
    .first<{ expires_at: number }>()
  return row?.expires_at ?? null
}

export async function deleteOAuthAccessToken(db: D1Database, tokenHash: string): Promise<void> {
  await db.prepare('DELETE FROM oauth_access_tokens WHERE token_hash = ?').bind(tokenHash).run()
}

/**
 * 解除綁定用：刪掉該 client 每一條授權鏈的 access token。
 * 靠 refresh token 表找 family，所以 batch 裡要排在刪 refresh token 之前。
 */
export function buildDeleteOAuthAccessTokensByClientStatement(
  db: D1Database,
  clientId: string,
): D1PreparedStatement {
  return db
    .prepare(
      'DELETE FROM oauth_access_tokens WHERE family IN (SELECT family FROM oauth_refresh_tokens WHERE client_id = ?)',
    )
    .bind(clientId)
}
