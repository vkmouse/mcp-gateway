import { describe, expect, it } from 'vitest'

import { decisionMessage, errorText, fatalText } from '@/utils/approveMessages'

describe('fatalText', () => {
  it.each([
    ['unknown_client', '找不到這個 client，請回到 client 重新連線。'],
    ['bad_redirect', 'client 提供的 redirect_uri 沒有註冊過，已拒絕。'],
    ['state_too_long', '授權請求的 state 太長，已拒絕。'],
    ['too_many_pending', '目前待核准的請求太多，請稍後再試。'],
  ])('錯誤碼 %s 有對應的說明', (code, text) => {
    expect(fatalText(code)).toBe(text)
  })

  it('不認得的錯誤碼與空字串顯示通用說明', () => {
    expect(fatalText('something_new')).toBe('授權請求無效。')
    expect(fatalText('')).toBe('授權請求無效。')
  })

  it('functions/authorize.ts 目前會產生的所有 fatal 錯誤碼，這裡都有專屬說明', () => {
    // 後端的 FatalCode：unknown_client、bad_redirect、state_too_long、too_many_pending
    for (const code of ['unknown_client', 'bad_redirect', 'state_too_long', 'too_many_pending']) {
      expect(fatalText(code)).not.toBe('授權請求無效。')
    }
  })
})

describe('decisionMessage', () => {
  it('請求已過期或被處理過', () => {
    expect(decisionMessage({ status: 'gone' })).toBe('這個授權請求已經過期或被處理過，請回到 client 重新發起授權。')
  })
})

describe('errorText', () => {
  it('Error 取它的 message', () => {
    expect(errorText(new Error('boom'))).toBe('boom')
    expect(errorText(new TypeError('Failed to fetch'))).toBe('Failed to fetch')
  })

  it('不是 Error 的東西轉成字串', () => {
    expect(errorText('boom')).toBe('boom')
    expect(errorText(404)).toBe('404')
    expect(errorText(null)).toBe('null')
    expect(errorText(undefined)).toBe('undefined')
  })

  it('自訂的 Error 子類別也取 message', () => {
    class MyError extends Error {}
    expect(errorText(new MyError('custom'))).toBe('custom')
  })
})
