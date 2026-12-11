import type { BackendState, BackendStatus } from '../types'

/** 顏色與記號的分級：ok 用主色、warn 用警示色、bad 用錯誤色、off 用次要色。 */
export type BackendTone = 'ok' | 'warn' | 'bad' | 'off'

/** 記號比分級多一種：還沒拿到結果（wait）。 */
export type MarkTone = BackendTone | 'wait'

interface Text {
  label: string
  hint: string
  tone: BackendTone
}

const TEXT: Record<BackendState, Text> = {
  online: { label: '已連線', hint: '', tone: 'ok' },
  disabled: { label: '已停用', hint: '它的工具不會出現在清單中。', tone: 'off' },
  offline: { label: '離線', hint: '連不到這個後端。請確認它和中間的 Tunnel 都在執行。', tone: 'bad' },
  timeout: { label: '沒有回應', hint: '後端沒有在時間內回應，請稍後再試。', tone: 'warn' },
  auth: { label: '被拒絕', hint: '後端拒絕了 token。請編輯並填入正確的 token。', tone: 'bad' },
  bad_response: { label: '回應異常', hint: '後端回了無法辨識的內容。請確認網址指到它的 MCP endpoint。', tone: 'warn' },
  token_error: { label: 'token 無法讀取', hint: '加密金鑰可能換過了。請編輯並重新填入 token。', tone: 'bad' },
}

/** 連線狀況要顯示的標籤、說明與分級。 */
export function backendText(state: BackendState): Text {
  return TEXT[state]
}

export interface StatusView {
  label: string
  hint: string
  tone: MarkTone
}

/**
 * 清單列與內頁共用：把「可能還沒回來」的狀況轉成標籤與記號。
 * unknown 是整批狀況取得失敗；此時不顯示可能已經過期的結果。
 */
export function statusView(status: BackendStatus | undefined, unknown: boolean): StatusView {
  if (unknown) return { label: '無法檢查', hint: '', tone: 'bad' }
  if (!status) return { label: '檢查中…', hint: '', tone: 'wait' }
  return backendText(status.state)
}

/** 內頁狀況卡的說明：取得失敗時顯示原因，連線正常時給回應時間，其餘依狀態給建議。 */
export function statusDetail(status: BackendStatus | undefined, statusError: string | null): string {
  if (statusError) return statusError
  if (!status) return '正在檢查連線狀況…'
  if (status.state !== 'online') return backendText(status.state).hint
  return status.tool_count === null
    ? `回應 ${status.latency_ms} ms。`
    : `回應 ${status.latency_ms} ms，${status.tool_count} 個工具。`
}

/** 網址的主機部分；不是合法網址就原樣回傳（清單列只顯示得出這個）。 */
export function hostOf(url: string): string {
  try {
    return new URL(url).host || url
  } catch {
    return url
  }
}

/** 一批狀況裡最近的檢查時間（Unix 秒）；還沒有結果是 null。 */
export function latestCheck(statuses: BackendStatus[] | undefined): number | null {
  return statuses?.length ? Math.max(...statuses.map((s) => s.checked_at)) : null
}

/** 檢查時間（Unix 秒）轉成當地時間 HH:MM:SS。 */
export function checkedAtText(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleTimeString('zh-TW', { hour12: false })
}

/** 最後使用時間（Unix 秒）轉成當地日期時間；沒有紀錄時照實說。 */
export function lastUsedText(unixSeconds: number | null): string {
  return unixSeconds === null ? '尚無紀錄' : new Date(unixSeconds * 1000).toLocaleString('zh-TW', { hour12: false })
}
