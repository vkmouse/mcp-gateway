export interface OAuthCodeRow {
  client_id: string
  redirect_uri: string
  code_challenge: string
  /** 過期時間，Unix 時間戳，單位：秒。 */
  expires_at: number
}

export interface InsertOAuthCodeInput extends OAuthCodeRow {
  /** 授權碼明文的 SHA-256；明文不落地。 */
  code_hash: string
}

export async function deleteExpiredOAuthCodes(db: D1Database, now: number): Promise<void> {
  await db.prepare('DELETE FROM oauth_codes WHERE expires_at <= ?').bind(now).run()
}

export async function countOAuthCodes(db: D1Database): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM oauth_codes').first<{ n: number }>()
  return row?.n ?? 0
}

export async function insertOAuthCode(db: D1Database, input: InsertOAuthCodeInput): Promise<void> {
  await db
    .prepare(
      `INSERT INTO oauth_codes (code_hash, client_id, redirect_uri, code_challenge, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(input.code_hash, input.client_id, input.redirect_uri, input.code_challenge, input.expires_at)
    .run()
}

/**
 * 以一條 SQL 取出並刪除授權碼，用完即刪，不論後續驗證成敗。同一個 code 同時送出兩次，
 * 只有一個請求拿得到記錄。不存在或已被取走時回傳 null。
 */
export async function consumeOAuthCode(
  db: D1Database,
  codeHash: string,
): Promise<OAuthCodeRow | null> {
  const row = await db
    .prepare(
      'DELETE FROM oauth_codes WHERE code_hash = ? RETURNING client_id, redirect_uri, code_challenge, expires_at',
    )
    .bind(codeHash)
    .first<OAuthCodeRow>()
  return row ?? null
}

/** 解除綁定用，跟其他表的同類操作放進同一個 db.batch()。 */
export function buildDeleteOAuthCodesByClientStatement(db: D1Database, clientId: string): D1PreparedStatement {
  return db.prepare('DELETE FROM oauth_codes WHERE client_id = ?').bind(clientId)
}
