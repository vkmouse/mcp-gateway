/** 管理密碼的鎖定計數；全域只有一列（id = 1）。 */

/** 資料表還不存在（第一次初始化）時沒有鎖定計數可用，呼叫端要先確認。 */
export async function adminThrottleTableExists(db: D1Database): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'admin_throttle'")
    .first()
  return row !== null
}

export async function ensureAdminThrottleRow(db: D1Database): Promise<void> {
  await db.prepare('INSERT OR IGNORE INTO admin_throttle (id, fails, locked_until) VALUES (1, 0, 0)').run()
}

/** 鎖定到什麼時候（Unix 秒）；沒有這一列回傳 null。 */
export async function findAdminLockedUntil(db: D1Database): Promise<number | null> {
  const row = await db
    .prepare('SELECT locked_until FROM admin_throttle WHERE id = 1')
    .first<{ locked_until: number }>()
  return row?.locked_until ?? null
}

/** 連續錯誤次數加一並回傳新值；沒有這一列回傳 null。 */
export async function incrementAdminFails(db: D1Database): Promise<number | null> {
  const row = await db
    .prepare('UPDATE admin_throttle SET fails = fails + 1 WHERE id = 1 RETURNING fails')
    .first<{ fails: number }>()
  return row?.fails ?? null
}

/** 鎖定到 `lockedUntil`（Unix 秒），同時把錯誤次數歸零。 */
export async function lockAdmin(db: D1Database, lockedUntil: number): Promise<void> {
  await db
    .prepare('UPDATE admin_throttle SET fails = 0, locked_until = ? WHERE id = 1')
    .bind(lockedUntil)
    .run()
}

export async function resetAdminFails(db: D1Database): Promise<void> {
  await db.prepare('UPDATE admin_throttle SET fails = 0 WHERE id = 1').run()
}
