import { createClientUsage } from './schema'

/** Service Token 在 client_usage 裡的 key 前綴；OAuth client 直接用 client_id。 */
export const SERVICE_KEY_PREFIX = 'service:'

export interface OAuthFrontendRow {
  client_id: string
  client_name: string
  /** 回呼網址清單，JSON 陣列文字。 */
  redirect_uris: string
  /** Unix 秒；授權了但還沒呼叫過是 null。 */
  last_used_at: number | null
}

export interface ServiceUsageRow {
  client_key: string
  last_used_at: number
}

const UPSERT = 'ON CONFLICT(client_key) DO UPDATE SET last_used_at = excluded.last_used_at'

/** 資料表是後來才加的：缺表時補建後重試一次。 */
async function withTable<T>(db: D1Database, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (e) {
    if (!String(e).includes('no such table: client_usage')) throw e
    await db.batch(createClientUsage(db))
    return run()
  }
}

/** 用 access token 的雜湊找出是哪個 client（經授權鏈 family），記下使用時間。 */
export async function touchOAuthClientUsage(db: D1Database, tokenHash: string, now: number): Promise<void> {
  await withTable(db, () =>
    db
      .prepare(
        `INSERT INTO client_usage (client_key, last_used_at)
           SELECT r.client_id, ? FROM oauth_access_tokens a
             JOIN oauth_refresh_tokens r ON r.family = a.family
            WHERE a.token_hash = ? LIMIT 1
         ${UPSERT}`,
      )
      .bind(now, tokenHash)
      .run(),
  )
}

export async function touchClientUsage(db: D1Database, clientKey: string, now: number): Promise<void> {
  await withTable(db, () =>
    db
      .prepare(`INSERT INTO client_usage (client_key, last_used_at) VALUES (?, ?) ${UPSERT}`)
      .bind(clientKey, now)
      .run(),
  )
}

/** 授權仍有效（還有沒過期的 refresh token）的 OAuth client 與其使用時間。 */
export async function listOAuthFrontends(db: D1Database, now: number): Promise<OAuthFrontendRow[]> {
  const { results } = await withTable(db, () =>
    db
      .prepare(
        `SELECT c.client_id, c.client_name, c.redirect_uris, u.last_used_at
           FROM oauth_clients c
           LEFT JOIN client_usage u ON u.client_key = c.client_id
          WHERE EXISTS (
            SELECT 1 FROM oauth_refresh_tokens r
             WHERE r.client_id = c.client_id AND r.idle_expires > ? AND r.abs_expires > ?
          )`,
      )
      .bind(now, now)
      .all<OAuthFrontendRow>(),
  )
  return results
}

export async function listServiceUsages(db: D1Database): Promise<ServiceUsageRow[]> {
  const { results } = await withTable(db, () =>
    db
      .prepare('SELECT client_key, last_used_at FROM client_usage WHERE client_key LIKE ?')
      .bind(`${SERVICE_KEY_PREFIX}%`)
      .all<ServiceUsageRow>(),
  )
  return results
}
