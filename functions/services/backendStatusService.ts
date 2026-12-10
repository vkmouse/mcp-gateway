import type { BackendRow } from '../repositories/backendRepository'
import type { Config } from '../utils/config'
import { now } from '../utils/constants'
import { isRecord } from '../utils/validation'
import { openTarget, postBackend, readRpcMessage, toolsListBody, type BackendFailure } from './backendService'

/** 檢查連線最多等多久；比一般工具呼叫短很多，頁面才不會一直轉圈。 */
const STATUS_TIMEOUT_MS = 5_000

/** online：後端正常回了 tools/list；disabled：已停用、不探測；其餘是分類出的失敗原因。 */
export type BackendState = 'online' | 'disabled' | BackendFailure

export interface BackendStatus {
  name: string
  state: BackendState
  enabled: boolean
  /** 這次檢查花的時間，單位：毫秒；沒探測時為 0。 */
  latencyMs: number
  /** 後端目前提供的工具數量；不在線，或工具清單分頁而數不完整時為 null。 */
  toolCount: number | null
  /** 後端的主機名稱（不含路徑與帳密），讓人確認連的是哪一台。 */
  host: string
  /** 檢查的時間，Unix 秒。 */
  checkedAt: number
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

/** 只取 tools/list 的第一頁：夠判斷「後端活著而且講得出 MCP」，也順便得到工具數量。 */
async function probe(cfg: Config, row: BackendRow): Promise<{ state: BackendState; toolCount: number | null }> {
  const target = await openTarget(cfg, row)
  if (!target) return { state: 'token_error', toolCount: null }
  const up = await postBackend(
    target,
    { body: toolsListBody('gateway-status'), method: 'tools/list' },
    Math.min(STATUS_TIMEOUT_MS, cfg.backendTimeoutMs),
  )
  if (!up.ok) {
    console.log(`[backend:${row.name}] 狀態檢查失敗：${up.kind}（${up.detail}）`)
    return { state: up.kind, toolCount: null }
  }
  const msg = await readRpcMessage(up.response)
  const result = msg && isRecord(msg.result) ? msg.result : null
  if (!result || !Array.isArray(result.tools)) return { state: 'bad_response', toolCount: null }
  const hasMore = typeof result.nextCursor === 'string' && result.nextCursor !== ''
  return { state: 'online', toolCount: hasMore ? null : result.tools.length }
}

async function checkOne(cfg: Config, row: BackendRow): Promise<BackendStatus> {
  const enabled = row.enabled === 1
  const base = { name: row.name, enabled, host: hostOf(row.url), checkedAt: now() }
  if (!enabled) return { ...base, state: 'disabled', latencyMs: 0, toolCount: null }
  const started = Date.now()
  const { state, toolCount } = await probe(cfg, row)
  return { ...base, state, latencyMs: Date.now() - started, toolCount }
}

/** 現在就逐一向每個後端確認一次連線狀況（並行；停用的不探測）。不寫入任何資料，也不動工具快取。 */
export async function checkBackends(cfg: Config, rows: BackendRow[]): Promise<BackendStatus[]> {
  return Promise.all(rows.map((row) => checkOne(cfg, row)))
}
