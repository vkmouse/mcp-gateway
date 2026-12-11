export interface OAuthPendingRow {
  request_id: string
  client_id: string
  redirect_uri: string
  state: string | null
  code_challenge: string
  /** Unix 時間戳，單位：秒。 */
  expires_at: number
}

export type InsertOAuthPendingInput = OAuthPendingRow

/** 一次性消耗時取回的欄位，足夠後續發授權碼或導回 client。 */
export type ConsumedOAuthPendingRow = Pick<
  OAuthPendingRow,
  'client_id' | 'redirect_uri' | 'state' | 'code_challenge'
>

/** 核准頁要顯示的資訊（join oauth_clients 取 client 名稱）。 */
export interface OAuthPendingView {
  client_name: string
  redirect_uri: string
}

export async function deleteExpiredOAuthPending(db: D1Database, now: number): Promise<void> {
  await db.prepare('DELETE FROM oauth_pending WHERE expires_at <= ?').bind(now).run()
}

export async function countOAuthPending(db: D1Database): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM oauth_pending').first<{ n: number }>()
  return row?.n ?? 0
}

export async function insertOAuthPending(
  db: D1Database,
  input: InsertOAuthPendingInput,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO oauth_pending (request_id, client_id, redirect_uri, state, code_challenge, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      input.request_id,
      input.client_id,
      input.redirect_uri,
      input.state,
      input.code_challenge,
      input.expires_at,
    )
    .run()
}

/** 請求不存在或已過期回傳 null。 */
export async function findOAuthPendingView(
  db: D1Database,
  requestId: string,
  now: number,
): Promise<OAuthPendingView | null> {
  const row = await db
    .prepare(
      `SELECT c.client_name AS client_name, p.redirect_uri AS redirect_uri
       FROM oauth_pending p JOIN oauth_clients c ON c.client_id = p.client_id
       WHERE p.request_id = ? AND p.expires_at > ?`,
    )
    .bind(requestId, now)
    .first<OAuthPendingView>()
  return row ?? null
}

/** 請求存在且尚未過期。 */
export async function existsActiveOAuthPending(
  db: D1Database,
  requestId: string,
  now: number,
): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS ok FROM oauth_pending WHERE request_id = ? AND expires_at > ?')
    .bind(requestId, now)
    .first()
  return row !== null
}

/**
 * 一次性消耗：以一條 SQL 取出並刪除。同時有多個請求時只有一個拿得到記錄；
 * 不存在或已被取走時回傳 null。
 */
export async function consumeOAuthPending(
  db: D1Database,
  requestId: string,
): Promise<ConsumedOAuthPendingRow | null> {
  const row = await db
    .prepare(
      'DELETE FROM oauth_pending WHERE request_id = ? RETURNING client_id, redirect_uri, state, code_challenge',
    )
    .bind(requestId)
    .first<ConsumedOAuthPendingRow>()
  return row ?? null
}

/** 解除綁定用，跟其他表的同類操作放進同一個 db.batch()。 */
export function buildDeleteOAuthPendingByClientStatement(db: D1Database, clientId: string): D1PreparedStatement {
  return db.prepare('DELETE FROM oauth_pending WHERE client_id = ?').bind(clientId)
}
