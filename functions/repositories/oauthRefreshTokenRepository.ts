export interface OAuthRefreshTokenRow {
  client_id: string
  /** 同一條授權鏈（經輪替串起來的所有 token）共用的識別。 */
  family: string
  /** 閒置到期時間，Unix 時間戳，單位：秒；每次輪替發出的新 token 重新計算。 */
  idle_expires: number
  /** 絕對到期時間，Unix 時間戳，單位：秒；同一條鏈相同，輪替不改變。 */
  abs_expires: number
  /** 被換掉的時間，Unix 時間戳，單位：秒；null 表示尚未使用（鏈的最新一個）。 */
  used_at: number | null
}

export interface InsertOAuthRefreshTokenInput {
  /** refresh token 明文的 SHA-256；明文不落地。 */
  token_hash: string
  client_id: string
  family: string
  created_at: number
  idle_expires: number
  abs_expires: number
}

export async function findOAuthRefreshTokenByHash(
  db: D1Database,
  tokenHash: string,
): Promise<OAuthRefreshTokenRow | null> {
  const row = await db
    .prepare(
      'SELECT client_id, family, idle_expires, abs_expires, used_at FROM oauth_refresh_tokens WHERE token_hash = ?',
    )
    .bind(tokenHash)
    .first<OAuthRefreshTokenRow>()
  return row ?? null
}

export async function deleteOAuthRefreshToken(db: D1Database, tokenHash: string): Promise<void> {
  await db.prepare('DELETE FROM oauth_refresh_tokens WHERE token_hash = ?').bind(tokenHash).run()
}

/**
 * 以一條 SQL 把尚未使用的 token 標記為已使用。同一個 token 同時送出兩次，只有一個請求
 * 回傳 true；不存在或已被使用時回傳 false。
 */
export async function markOAuthRefreshTokenUsed(
  db: D1Database,
  tokenHash: string,
  now: number,
): Promise<boolean> {
  const row = await db
    .prepare('UPDATE oauth_refresh_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL RETURNING token_hash')
    .bind(now, tokenHash)
    .first()
  return row !== null
}

/** 只組出 statement 不執行，供發 token 時跟其他表一起放進 db.batch() 交易。 */
export function buildDeleteExpiredOAuthRefreshTokensStatement(
  db: D1Database,
  now: number,
): D1PreparedStatement {
  return db
    .prepare('DELETE FROM oauth_refresh_tokens WHERE idle_expires <= ? OR abs_expires <= ?')
    .bind(now, now)
}

/** 新增鏈上最新的一列，`used_at` 為 NULL。 */
export function buildInsertOAuthRefreshTokenStatement(
  db: D1Database,
  input: InsertOAuthRefreshTokenInput,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO oauth_refresh_tokens
           (token_hash, client_id, family, created_at, idle_expires, abs_expires, used_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)`,
    )
    .bind(
      input.token_hash,
      input.client_id,
      input.family,
      input.created_at,
      input.idle_expires,
      input.abs_expires,
    )
}

/** 作廢整條鏈：刪除該 family 的所有列。跟 access token 的同名操作放進同一個 db.batch()。 */
export function buildDeleteOAuthRefreshTokensByFamilyStatement(
  db: D1Database,
  family: string,
): D1PreparedStatement {
  return db.prepare('DELETE FROM oauth_refresh_tokens WHERE family = ?').bind(family)
}

/** 解除綁定用，跟其他表的同類操作放進同一個 db.batch()。 */
export function buildDeleteOAuthRefreshTokensByClientStatement(db: D1Database, clientId: string): D1PreparedStatement {
  return db.prepare('DELETE FROM oauth_refresh_tokens WHERE client_id = ?').bind(clientId)
}
