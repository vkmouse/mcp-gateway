/**
 * 工具命名空間：`<後端名稱>__<工具名稱>`。命名空間只在 gateway 處理，後端看到的永遠是原始工具名稱。
 * 後端名稱限制為 `[a-z0-9-]`、1～32 字元，不會含 `__`，所以以第一個 `__` 切開不會出錯。
 */
export const NAMESPACE_SEP = '__'

const BACKEND_NAME = /^[a-z0-9-]{1,32}$/

/** 保留字：`/api/backends/status` 是靜態路由，會蓋掉同名後端的 `/api/backends/<name>`。 */
export const RESERVED_BACKEND_NAMES: readonly string[] = ['status']

/** 後端名稱的格式（也是 mcp-adapter 的路徑名稱規則）。 */
export function isBackendName(s: unknown): s is string {
  return typeof s === 'string' && BACKEND_NAME.test(s)
}

export function qualifyToolName(backend: string, tool: string): string {
  return `${backend}${NAMESPACE_SEP}${tool}`
}

/** 把 `<後端>__<工具>` 切開；格式不對（沒有前綴、後端名稱不合法、工具名稱為空）回 null。 */
export function splitToolName(full: string): { backend: string; tool: string } | null {
  const i = full.indexOf(NAMESPACE_SEP)
  if (i <= 0) return null
  const backend = full.slice(0, i)
  const tool = full.slice(i + NAMESPACE_SEP.length)
  return isBackendName(backend) && tool !== '' ? { backend, tool } : null
}
