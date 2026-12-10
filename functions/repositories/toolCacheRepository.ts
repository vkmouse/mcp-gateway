/** 各後端工具清單的快取；每個後端一列，沒成功抓過就沒有那一列。 */
export interface ToolCacheRow {
  backend_name: string
  /** 工具清單的 JSON 陣列文字（後端原始的工具名稱，尚未加命名空間前綴）。 */
  tools_json: string
  /** Unix 時間戳，單位：秒。 */
  fetched_at: number
}

export async function listToolCaches(db: D1Database): Promise<ToolCacheRow[]> {
  const { results } = await db
    .prepare('SELECT backend_name, tools_json, fetched_at FROM tool_cache')
    .all<ToolCacheRow>()
  return results
}

export async function findToolCache(db: D1Database, backendName: string): Promise<ToolCacheRow | null> {
  const row = await db
    .prepare('SELECT backend_name, tools_json, fetched_at FROM tool_cache WHERE backend_name = ?')
    .bind(backendName)
    .first<ToolCacheRow>()
  return row ?? null
}

export async function upsertToolCache(
  db: D1Database,
  backendName: string,
  toolsJson: string,
  fetchedAt: number,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO tool_cache (backend_name, tools_json, fetched_at) VALUES (?, ?, ?)
       ON CONFLICT(backend_name) DO UPDATE SET tools_json = excluded.tools_json, fetched_at = excluded.fetched_at`,
    )
    .bind(backendName, toolsJson, fetchedAt)
    .run()
}

export async function deleteToolCache(db: D1Database, backendName: string): Promise<void> {
  await db.prepare('DELETE FROM tool_cache WHERE backend_name = ?').bind(backendName).run()
}
