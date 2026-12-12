/** GET /api/authorize/pending 的回應。 */
export interface PendingView {
  client_name: string
  redirect_uri: string
}

/** POST /api/authorize/decision 的結果。 */
export type DecisionResult =
  | { status: 'redirect'; redirect: string }
  | { status: 'gone' }

/** gateway 對某個後端的連線狀況：online 與 disabled（停用、不探測）之外都是失敗原因。 */
export type BackendState = 'online' | 'disabled' | 'offline' | 'timeout' | 'auth' | 'bad_response' | 'token_error'

/** GET /api/backends/status 裡的一筆。 */
export interface BackendStatus {
  name: string
  state: BackendState
  enabled: boolean
  /** 這次檢查花的時間（毫秒）。 */
  latency_ms: number
  /** 後端的工具數量；不在線或數不完整時為 null。 */
  tool_count: number | null
  /** 後端的主機名稱。 */
  host: string
  /** 檢查的時間（Unix 秒）。 */
  checked_at: number
}

/** GET /api/backends 裡的一筆。token 只寫不讀，不會出現在這裡。 */
export interface Backend {
  name: string
  url: string
  enabled: boolean
  created_at: number
  updated_at: number
}

/** 新增後端要送的欄位。 */
export interface NewBackend {
  name: string
  url: string
  token: string
}

/** 編輯後端：沒帶的欄位不變。 */
export interface BackendChanges {
  url?: string
  token?: string
  enabled?: boolean
}

/** GET /api/clients 裡的一筆：授權中的客戶端。 */
export interface Client {
  client_id: string
  client_name: string
  redirect_uri: string
  /** 最後一次換發 token 的時間（Unix 秒）。 */
  last_issued_at: number
}

/** GET /api/backends/<name>/tools 裡的一個工具；名稱是後端原始名稱，不含前綴。 */
export interface BackendTool {
  name: string
  title?: string
  description?: string
}

/** GET /api/backends/<name>/tools 的回應。 */
export interface BackendToolList {
  tools: BackendTool[]
  /** 這份清單向後端取得的時間（Unix 秒）；從沒取得過為 null。 */
  fetched_at: number | null
  /** 這次重抓失敗，回的是舊快取。 */
  stale: boolean
}
