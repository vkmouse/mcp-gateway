export interface OAuthClientRow {
  client_id: string
  client_name: string
  /** 回呼網址清單，JSON 陣列文字。 */
  redirect_uris: string
  /** Unix 時間戳，單位：秒。 */
  created_at: number
}

export type InsertOAuthClientInput = OAuthClientRow

const OAUTH_CLIENT_COLUMNS = `client_id, client_name, redirect_uris, created_at`

export async function findOAuthClientById(
  db: D1Database,
  clientId: string,
): Promise<OAuthClientRow | null> {
  const row = await db
    .prepare(`SELECT ${OAUTH_CLIENT_COLUMNS} FROM oauth_clients WHERE client_id = ?`)
    .bind(clientId)
    .first<OAuthClientRow>()
  return row ?? null
}

export async function countOAuthClients(db: D1Database): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM oauth_clients').first<{ n: number }>()
  return row?.n ?? 0
}

/**
 * 刪掉「沒有任何有效 refresh token」的 client，建立時間最舊的先刪，最多 `limit` 筆。
 * 判斷「有效」需要看 oauth_refresh_tokens，所以這條 SQL 跨了兩張表。
 */
export async function deleteReclaimableOAuthClients(
  db: D1Database,
  now: number,
  limit: number,
): Promise<void> {
  await db
    .prepare(
      `DELETE FROM oauth_clients WHERE client_id IN (
           SELECT c.client_id FROM oauth_clients c
           WHERE NOT EXISTS (
             SELECT 1 FROM oauth_refresh_tokens r
             WHERE r.client_id = c.client_id AND r.idle_expires > ? AND r.abs_expires > ?
           )
           ORDER BY c.created_at ASC LIMIT ?
         )`,
    )
    .bind(now, now, limit)
    .run()
}

export interface ActiveOAuthClientRow extends OAuthClientRow {
  /** 最後一次換發 token 的時間，Unix 時間戳，單位：秒。 */
  last_issued_at: number
}

/** 還有有效 refresh token 的 client，最近換發的排前面。 */
export async function listActiveOAuthClients(db: D1Database, now: number): Promise<ActiveOAuthClientRow[]> {
  const { results } = await db
    .prepare(
      `SELECT c.client_id, c.client_name, c.redirect_uris, c.created_at, MAX(r.created_at) AS last_issued_at
         FROM oauth_clients c
         JOIN oauth_refresh_tokens r ON r.client_id = c.client_id
        WHERE r.idle_expires > ? AND r.abs_expires > ?
        GROUP BY c.client_id
        ORDER BY last_issued_at DESC, c.client_name`,
    )
    .bind(now, now)
    .all<ActiveOAuthClientRow>()
  return results
}

export async function insertOAuthClient(
  db: D1Database,
  input: InsertOAuthClientInput,
): Promise<void> {
  await db
    .prepare('INSERT INTO oauth_clients (client_id, client_name, redirect_uris, created_at) VALUES (?, ?, ?, ?)')
    .bind(input.client_id, input.client_name, input.redirect_uris, input.created_at)
    .run()
}

export async function updateOAuthClientName(db: D1Database, clientId: string, clientName: string): Promise<void> {
  await db.prepare('UPDATE oauth_clients SET client_name = ? WHERE client_id = ?').bind(clientName, clientId).run()
}
