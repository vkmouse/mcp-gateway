import * as backendRepository from '../repositories/backendRepository'
import type { BackendRow } from '../repositories/backendRepository'
import type { Config } from '../utils/config'
import { qualifyToolName, splitToolName } from '../utils/namespace'
import { isRecord } from '../utils/validation'
import { EMPTY_RETRY_MS, findBackendTools, getBackendTools } from './toolListService'

export interface ToolList {
  tools: unknown[]
  /** 請 client 多久後再來問，單位：毫秒。 */
  ttlMs: number
}

/** 工具定義加上命名空間前綴；其他欄位原樣保留。 */
function qualify(backend: string, tool: unknown): unknown[] {
  if (!isRecord(tool) || typeof tool.name !== 'string') return []
  return [{ ...tool, name: qualifyToolName(backend, tool.name) }]
}

/**
 * 聚合所有啟用中的後端的工具清單，名稱加上 `<後端>__` 前綴（後端依名稱排序，各後端內維持原順序）。
 * 只有在這裡處理命名空間。有後端從沒成功抓過清單時，請 client 早點再來問。
 */
export async function listAggregatedTools(cfg: Config, db: D1Database): Promise<ToolList> {
  const backends = (await backendRepository.listBackends(db)).filter((b) => b.enabled === 1)
  const parts = await getBackendTools(cfg, db, backends)
  const tools = parts.flatMap((p) => p.tools.flatMap((t) => qualify(p.backend, t)))
  const ttls = parts.map((p) => p.ttlMs)
  if (parts.length < backends.length || parts.length === 0) ttls.push(EMPTY_RETRY_MS)
  return { tools, ttlMs: Math.min(...ttls) }
}

export interface ToolRoute {
  backend: BackendRow
  /** 去掉前綴後的原始工具名稱，原樣轉送給後端。 */
  toolName: string
  /** 後端清單裡這個工具的 inputSchema；快取裡找不到這個工具（或沒有快取）時為 undefined。 */
  inputSchema: unknown
}

/**
 * 依工具名稱的命名空間找到後端。名稱沒有前綴、後端不存在或已停用回 null。
 * 快取裡沒有這個工具不擋：快取可能比後端舊，工具存不存在交給後端判斷。
 */
export async function resolveToolCall(cfg: Config, db: D1Database, fullName: string): Promise<ToolRoute | null> {
  const parts = splitToolName(fullName)
  if (!parts) return null
  const backend = await backendRepository.findBackend(db, parts.backend)
  if (!backend || backend.enabled !== 1) return null
  const tools = await findBackendTools(cfg, db, backend)
  const def = tools?.find((t) => isRecord(t) && t.name === parts.tool)
  return { backend, toolName: parts.tool, inputSchema: isRecord(def) ? def.inputSchema : undefined }
}
