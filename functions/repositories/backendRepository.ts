/** 一個後端的設定。`token_enc` 是 AES-GCM 加密後的 Bearer token，這一層不碰明文。 */
export interface BackendRow {
  name: string
  url: string
  token_enc: string
  /** 1 啟用、0 停用。 */
  enabled: number
  /** Unix 秒。 */
  created_at: number
  updated_at: number
}

const COLUMNS = 'name, url, token_enc, enabled, created_at, updated_at'

export async function listBackends(db: D1Database): Promise<BackendRow[]> {
  const { results } = await db.prepare(`SELECT ${COLUMNS} FROM backends ORDER BY name`).all<BackendRow>()
  return results
}

export async function findBackend(db: D1Database, name: string): Promise<BackendRow | null> {
  const row = await db.prepare(`SELECT ${COLUMNS} FROM backends WHERE name = ?`).bind(name).first<BackendRow>()
  return row ?? null
}

/** 新增；名稱已存在回 false。 */
export async function insertBackend(db: D1Database, row: BackendRow): Promise<boolean> {
  const r = await db
    .prepare(`INSERT INTO backends (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(name) DO NOTHING`)
    .bind(row.name, row.url, row.token_enc, row.enabled, row.created_at, row.updated_at)
    .run()
  return r.meta.changes > 0
}

/** 以 name 更新 url、token_enc、enabled 與 updated_at（name 與 created_at 不變）；找不到回 false。 */
export async function updateBackend(db: D1Database, row: BackendRow): Promise<boolean> {
  const r = await db
    .prepare('UPDATE backends SET url = ?, token_enc = ?, enabled = ?, updated_at = ? WHERE name = ?')
    .bind(row.url, row.token_enc, row.enabled, row.updated_at, row.name)
    .run()
  return r.meta.changes > 0
}

/** 刪除；找不到回 false。 */
export async function deleteBackend(db: D1Database, name: string): Promise<boolean> {
  const r = await db.prepare('DELETE FROM backends WHERE name = ?').bind(name).run()
  return r.meta.changes > 0
}
