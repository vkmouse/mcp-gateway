import { resetDatabase } from '../repositories/schema'

/** 建立 D1 資料表。會先刪掉既有的表，OAuth 授權、後端設定與工具快取全部清空。 */
export async function initialize(db: D1Database): Promise<void> {
  await resetDatabase(db)
  console.log('[db] 資料庫已重新初始化')
}
