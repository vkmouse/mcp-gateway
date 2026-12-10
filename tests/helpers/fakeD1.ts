import { DatabaseSync } from 'node:sqlite'

import { resetDatabase } from '@functions/repositories/schema'

/**
 * 測試用的假 D1：底層是 Node 內建的 SQLite（與 D1 同一個資料庫引擎），所以 repository 與
 * service 跑的是真的 SQL，包含 `DELETE … RETURNING`、`UPDATE … WHERE used_at IS NULL` 這類原子語意。
 * 只實作程式碼實際用到的介面：prepare / bind / first / all / run / batch。
 */

type Param = null | number | string | bigint

interface ExecResult {
  success: true
  results: Record<string, unknown>[]
  meta: { changes: number; last_row_id: number }
}

class FakeStatement {
  constructor(
    private readonly sqlite: DatabaseSync,
    readonly sql: string,
    private readonly params: Param[] = [],
  ) {}

  bind(...values: unknown[]): FakeStatement {
    return new FakeStatement(this.sqlite, this.sql, values as Param[])
  }

  /** 對應 D1：沒有資料回 null；帶欄位名稱時只回該欄位的值。 */
  async first<T = Record<string, unknown>>(column?: string): Promise<T | null> {
    const row = this.sqlite.prepare(this.sql).get(...this.params)
    if (row === undefined) return null
    return (column === undefined ? { ...row } : row[column]) as T
  }

  async all<T = Record<string, unknown>>(): Promise<ExecResult & { results: T[] }> {
    return this.execute() as ExecResult & { results: T[] }
  }

  async run(): Promise<ExecResult> {
    return this.execute()
  }

  /** 同步執行；有回傳欄位的語句（SELECT、RETURNING）收集資料列，其餘回報影響筆數。 */
  execute(): ExecResult {
    const stmt = this.sqlite.prepare(this.sql)
    if (stmt.columns().length > 0) {
      const results = stmt.all(...this.params).map((r) => ({ ...r }))
      return { success: true, results, meta: { changes: 0, last_row_id: 0 } }
    }
    const info = stmt.run(...this.params)
    return {
      success: true,
      results: [],
      meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) },
    }
  }
}

export interface TestDb extends D1Database {
  /** 直接操作底層 SQLite，供測試塞資料或檢查結果。 */
  sqlite: DatabaseSync
}

/** 空的記憶體資料庫（沒有任何資料表）。 */
export function createFakeD1(): TestDb {
  const sqlite = new DatabaseSync(':memory:')
  const db = {
    sqlite,
    prepare: (sql: string) => new FakeStatement(sqlite, sql),
    /** 與 D1 相同：整批在同一個交易內，任何一條失敗就全部還原。 */
    async batch(statements: FakeStatement[]) {
      sqlite.exec('BEGIN')
      try {
        const results = statements.map((s) => s.execute())
        sqlite.exec('COMMIT')
        return results
      } catch (e) {
        sqlite.exec('ROLLBACK')
        throw e
      }
    },
  }
  return db as unknown as TestDb
}

/** 已用 schema.ts 建好所有資料表的資料庫。 */
export async function createTestDb(): Promise<TestDb> {
  const db = createFakeD1()
  await resetDatabase(db)
  return db
}
