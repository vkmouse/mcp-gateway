import type { BackendState } from '../types'

/** 顏色與記號的分級：ok 用主色、warn 用警示色、bad 用錯誤色、off 用次要色。 */
export type BackendTone = 'ok' | 'warn' | 'bad' | 'off'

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

/** 檢查時間（Unix 秒）轉成當地時間 HH:MM:SS。 */
export function checkedAtText(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleTimeString('zh-TW', { hour12: false })
}
