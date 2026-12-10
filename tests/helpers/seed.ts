import * as backendRepository from '@functions/repositories/backendRepository'
import type { BackendRow } from '@functions/repositories/backendRepository'
import * as toolCacheRepository from '@functions/repositories/toolCacheRepository'
import { encryptSecret } from '@functions/utils/crypto'
import { BACKEND_TOKEN, BACKEND_TOKEN_KEY } from './context'
import type { TestDb } from './fakeD1'
import { T0 } from './time'

/** 後端 `<name>` 預設的網址（模擬 mcp-adapter 的 `/mcp/<name>` 路徑）。 */
export const backendUrl = (name: string): string => `https://adapter.example.com/mcp/${name}`

/** 在 D1 放一個後端（token 用 BACKEND_TOKEN_KEY 加密，與 loadConfig 的測試設定一致）。 */
export async function seedBackend(
  db: TestDb,
  name: string,
  opts: { url?: string; token?: string; enabled?: boolean; key?: string } = {},
): Promise<BackendRow> {
  const row: BackendRow = {
    name,
    url: opts.url ?? backendUrl(name),
    token_enc: await encryptSecret(opts.token ?? BACKEND_TOKEN, opts.key ?? BACKEND_TOKEN_KEY),
    enabled: (opts.enabled ?? true) ? 1 : 0,
    created_at: T0,
    updated_at: T0,
  }
  await backendRepository.insertBackend(db, row)
  return row
}

/** 直接寫入某後端的工具快取。 */
export async function seedToolCache(db: TestDb, name: string, tools: unknown[], fetchedAt = T0): Promise<void> {
  await toolCacheRepository.upsertToolCache(db, name, JSON.stringify(tools), fetchedAt)
}
