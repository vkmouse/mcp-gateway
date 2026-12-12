import type { Backend, BackendChanges, BackendStatus, BackendToolList, DecisionResult, Client, NewBackend, PendingView } from '../types'
import { getAccessHeaders, refreshAccessToken } from './auth'

/**
 * 每次呼叫 /api/* 都帶 Access Service Token（從 localStorage 讀），並送出 cookie。
 * Access 保護到的路徑會在邊緣驗 header，我們的 middleware 驗 access_token cookie。
 * access token 過期（401）時換一次新的再重試；換不到就請使用者重新登入。
 */
async function authorizedFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const send = () =>
    fetch(input, {
      ...init,
      credentials: 'include',
      headers: { ...getAccessHeaders(), ...(init.headers ?? {}) },
    })
  let res = await send()
  if (res.status === 401 && (await refreshAccessToken())) res = await send()
  if (res.status === 401) throw new Error('登入已失效，請重新整理頁面再登入。')
  return res
}

/** 請求不存在或已過期（404）。 */
export class GoneError extends Error {
  constructor() {
    super('授權請求不存在或已過期')
  }
}

export async function fetchPending(requestId: string): Promise<PendingView> {
  const res = await authorizedFetch(`/api/authorize/pending?rid=${encodeURIComponent(requestId)}`)
  if (res.status === 404) throw new GoneError()
  if (!res.ok) throw new Error(`無法讀取授權請求（${res.status}）`)
  return res.json()
}

export async function postDecision(requestId: string, approve: boolean): Promise<DecisionResult> {
  const res = await authorizedFetch('/api/authorize/decision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ request_id: requestId, approve }),
  })
  if (res.ok) {
    const body: { redirect: string } = await res.json()
    return { status: 'redirect', redirect: body.redirect }
  }
  if (res.status === 410) return { status: 'gone' }
  throw new Error(`送出失敗（${res.status}）`)
}

/** 現在就向每個後端確認一次連線狀況（連不上也是 200，狀態在各筆的 state 欄位）。 */
export async function fetchBackendStatuses(): Promise<BackendStatus[]> {
  const res = await authorizedFetch('/api/backends/status')
  if (!res.ok) throw new Error(`無法取得連線狀況（${res.status}）`)
  return ((await res.json()) as { backends: BackendStatus[] }).backends
}

export async function fetchBackends(): Promise<Backend[]> {
  const res = await authorizedFetch('/api/backends')
  if (!res.ok) throw new Error(`無法讀取後端清單（${res.status}）`)
  return ((await res.json()) as { backends: Backend[] }).backends
}

export async function fetchBackendTools(name: string): Promise<BackendToolList> {
  const res = await authorizedFetch(`${backendPath(name)}/tools`)
  if (!res.ok) throw new Error(`無法讀取工具清單（${res.status}）`)
  return res.json()
}

export async function fetchClients(): Promise<Client[]> {
  const res = await authorizedFetch('/api/clients')
  if (!res.ok) throw new Error(`無法讀取客戶端清單（${res.status}）`)
  return ((await res.json()) as { clients: Client[] }).clients
}

/** 寫入類的呼叫：失敗時優先用伺服器給的中文說明。 */
async function write(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<void> {
  const res = await authorizedFetch(path, {
    method,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  if (res.ok) return
  const detail = (await res.json().catch(() => null)) as { message?: string } | null
  throw new Error(detail?.message ?? `操作失敗（${res.status}）`)
}

const backendPath = (name: string) => `/api/backends/${encodeURIComponent(name)}`

const clientPath = (id: string) => `/api/clients/${encodeURIComponent(id)}`

export const renameClient = (id: string, name: string) => write(clientPath(id), 'PUT', { client_name: name })
export const unbindClient = (id: string) => write(clientPath(id), 'DELETE')

export const createBackend = (input: NewBackend) => write('/api/backends', 'POST', input)
export const updateBackend = (name: string, changes: BackendChanges) => write(backendPath(name), 'PUT', changes)
export const deleteBackend = (name: string) => write(backendPath(name), 'DELETE')
