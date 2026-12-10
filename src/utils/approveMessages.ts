import type { DecisionResult } from '../types'

/** 核准 / 拒絕送出後，不會導向 client 的那幾種結果。 */
export type FailedDecision = Exclude<DecisionResult, { status: 'redirect' }>

/** /approve?error=<碼> 的說明；碼由 functions/authorize.ts 在 client_id 或 redirect_uri 不可信時帶過來。 */
const FATAL_TEXT: Record<string, string> = {
  unknown_client: '找不到這個 client，請回到 client 重新連線。',
  bad_redirect: 'client 提供的 redirect_uri 沒有註冊過，已拒絕。',
  state_too_long: '授權請求的 state 太長，已拒絕。',
  too_many_pending: '目前待核准的請求太多，請稍後再試。',
}

/** 不可信的授權請求要顯示的說明；不認得的錯誤碼顯示通用說明。 */
export function fatalText(code: string): string {
  return FATAL_TEXT[code] ?? '授權請求無效。'
}

/** 送出核准 / 拒絕後，沒有導向 client 時要顯示的訊息。 */
export function decisionMessage(result: FailedDecision): string {
  switch (result.status) {
    case 'gone':
      return '這個授權請求已經過期或被處理過，請回到 client 重新發起授權。'
  }
}

/** 任何被丟出來的東西轉成要顯示的文字（不一定是 Error 物件）。 */
export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}
