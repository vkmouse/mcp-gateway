import type { BackendRow } from '../repositories/backendRepository'
import * as toolCacheRepository from '../repositories/toolCacheRepository'
import type { Config } from '../utils/config'
import { now } from '../utils/constants'
import { fetchBackendTools, openTarget } from './backendService'

/** 向後端重抓工具清單時最多等多久（各後端並行，所以 tools/list 最壞只等這麼久，不會加總）。 */
const TOOLS_FETCH_TIMEOUT_MS = 10_000
/** 拿不到新清單、改用舊快取時，請 client 多久後再來問。 */
export const STALE_RETRY_MS = 30_000
/** 有後端連快取都沒有（從沒成功抓過）時，請 client 多久後再來問。 */
export const EMPTY_RETRY_MS = 10_000

interface CachedTools {
  tools: unknown[]
  /** Unix 秒。 */
  fetchedAt: number
}

export interface BackendTools {
  backend: string
  /** 後端原始的工具名稱（尚未加命名空間前綴）。 */
  tools: unknown[]
  /** 請 client 多久後再來問，單位：毫秒。 */
  ttlMs: number
}

function parseCache(row: toolCacheRepository.ToolCacheRow | null | undefined): CachedTools | null {
  if (!row) return null
  try {
    const tools: unknown = JSON.parse(row.tools_json)
    return Array.isArray(tools) ? { tools, fetchedAt: row.fetched_at } : null
  } catch {
    return null
  }
}

/** 向後端重抓並寫入快取；後端連不上、token 解不開或回應不對回 null。 */
async function refetch(cfg: Config, db: D1Database, backend: BackendRow, at: number): Promise<unknown[] | null> {
  const target = await openTarget(cfg, backend)
  if (!target) return null
  const tools = await fetchBackendTools(target, Math.min(TOOLS_FETCH_TIMEOUT_MS, cfg.backendTimeoutMs))
  if (!tools) return null
  await toolCacheRepository.upsertToolCache(db, backend.name, JSON.stringify(tools), at)
  return tools
}

async function resolveOne(
  cfg: Config,
  db: D1Database,
  backend: BackendRow,
  cached: CachedTools | null,
  at: number,
): Promise<BackendTools | null> {
  if (cached) {
    const ageMs = (at - cached.fetchedAt) * 1000
    if (ageMs < cfg.toolsFreshMs) return { backend: backend.name, tools: cached.tools, ttlMs: cfg.toolsFreshMs - ageMs }
  }
  const fresh = await refetch(cfg, db, backend, at)
  if (fresh) return { backend: backend.name, tools: fresh, ttlMs: cfg.toolsFreshMs }
  if (cached) return { backend: backend.name, tools: cached.tools, ttlMs: STALE_RETRY_MS }
  return null
}

/**
 * 各後端的工具清單，每個後端各自判斷：快取新鮮就直接用；過期就當下重抓並更新 D1（各後端並行）；
 * 重抓失敗仍用舊快取；從沒成功抓過的後端不在結果裡。後端離線不會讓整份清單失敗。
 */
export async function getBackendTools(cfg: Config, db: D1Database, backends: BackendRow[]): Promise<BackendTools[]> {
  if (backends.length === 0) return []
  const t = now()
  const caches = new Map((await toolCacheRepository.listToolCaches(db)).map((row) => [row.backend_name, row]))
  const results = await Promise.all(backends.map((b) => resolveOne(cfg, db, b, parseCache(caches.get(b.name)), t)))
  return results.filter((r): r is BackendTools => r !== null)
}

/**
 * tools/call 用：取單一後端的工具定義（要它的 inputSchema 來處理 Mcp-Param-*）。
 * 有快取就用，不管新不新鮮（不為了一次呼叫多等一次重抓）；完全沒有才重抓一次。
 */
export async function findBackendTools(cfg: Config, db: D1Database, backend: BackendRow): Promise<unknown[] | null> {
  const cached = parseCache(await toolCacheRepository.findToolCache(db, backend.name))
  if (cached) return cached.tools
  return refetch(cfg, db, backend, now())
}
