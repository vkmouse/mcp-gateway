import { describe, expect, it } from 'vitest'

import {
  bearerToken,
  buildAuthRedirect,
  buildRedirect,
  corsOpen,
  jsonResponse,
  methodNotAllowed,
  oauthError,
  pct,
  readJsonBody,
  readLimitedText,
  redirectResponse,
  sameOriginOk,
} from '@functions/utils/http'

const req = (headers: Record<string, string> = {}, body?: string) =>
  new Request('https://gateway.test/x', { method: 'POST', headers, body })

describe('jsonResponse', () => {
  it('預設 200，內容為 JSON，且禁止快取', async () => {
    const res = jsonResponse({ a: 1 })
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/json')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.get('Pragma')).toBe('no-cache')
    expect(await res.json()).toEqual({ a: 1 })
  })

  it('可指定狀態碼與額外標頭', () => {
    const res = jsonResponse({}, 429, { 'Retry-After': '5' })
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('5')
  })

  it('呼叫端不能覆蓋 Content-Type 與禁止快取的標頭', () => {
    const res = jsonResponse({}, 200, { 'Content-Type': 'text/html', 'Cache-Control': 'public' })
    expect(res.headers.get('Content-Type')).toBe('application/json')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })
})

describe('oauthError', () => {
  it('回 RFC 6749 格式的錯誤', async () => {
    const res = oauthError(400, 'invalid_request', 'bad')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_request', error_description: 'bad' })
  })
})

describe('pct', () => {
  it('RFC 3986 的 unreserved 字元原樣保留', () => {
    expect(pct('AZaz09-._~')).toBe('AZaz09-._~')
  })

  it('其餘字元一律百分比編碼（大寫十六進位）', () => {
    expect(pct('a b&c=d/e?f')).toBe('a%20b%26c%3Dd%2Fe%3Ff')
  })

  it('多位元組字元逐位元組編碼', () => {
    expect(pct('中')).toBe('%E4%B8%AD')
  })
})

describe('buildRedirect', () => {
  it('網址沒有 query 時用 ? 接上參數', () => {
    expect(buildRedirect('https://c.test/cb', [['code', 'abc']])).toBe('https://c.test/cb?code=abc')
  })

  it('網址已有 query 時用 & 接上參數', () => {
    expect(buildRedirect('https://c.test/cb?x=1', [['code', 'abc']])).toBe('https://c.test/cb?x=1&code=abc')
  })

  it('參數值會編碼，並依序用 & 連接', () => {
    expect(
      buildRedirect('https://c.test/cb', [
        ['state', 'st ate&1'],
        ['iss', 'https://gw.test'],
      ]),
    ).toBe('https://c.test/cb?state=st%20ate%261&iss=https%3A%2F%2Fgw.test')
  })
})

describe('buildAuthRedirect', () => {
  const ISSUER = 'https://gateway.test'

  it('依序帶 params、state、iss', () => {
    expect(buildAuthRedirect('https://c.test/cb', ISSUER, 'st', [['code', 'abc']])).toBe(
      'https://c.test/cb?code=abc&state=st&iss=https%3A%2F%2Fgateway.test',
    )
  })

  it('client 沒給 state 就不帶 state，iss 仍然帶在最後', () => {
    expect(buildAuthRedirect('https://c.test/cb', ISSUER, undefined, [['error', 'access_denied']])).toBe(
      'https://c.test/cb?error=access_denied&iss=https%3A%2F%2Fgateway.test',
    )
  })

  it('空字串的 state 也要帶（和沒給是兩回事）', () => {
    expect(buildAuthRedirect('https://c.test/cb', ISSUER, '', [['code', 'abc']])).toContain('&state=&iss=')
  })

  it('不會改動呼叫端傳進來的 params 陣列', () => {
    const params: Array<[string, string]> = [['code', 'abc']]
    buildAuthRedirect('https://c.test/cb', ISSUER, 'st', params)
    expect(params).toEqual([['code', 'abc']])
  })

  it('redirect_uri 已有 query 時用 & 接上', () => {
    expect(buildAuthRedirect('https://c.test/cb?x=1', ISSUER, undefined, [['code', 'abc']])).toMatch(
      /^https:\/\/c\.test\/cb\?x=1&code=abc&iss=/,
    )
  })
})

describe('redirectResponse', () => {
  it('回 302、帶 Location 並禁止快取', () => {
    const res = redirectResponse('https://c.test/cb')
    expect(res.status).toBe(302)
    expect(res.headers.get('Location')).toBe('https://c.test/cb')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })
})

describe('methodNotAllowed', () => {
  it('回 405 的 JSON，並在 Allow 列出允許的 method', async () => {
    const res = methodNotAllowed('GET, POST')
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('GET, POST')
    expect(await res.json()).toEqual({ error: 'method_not_allowed' })
  })
})

describe('bearerToken', () => {
  it('取出 Bearer 後面的 token', () => {
    expect(bearerToken(req({ Authorization: 'Bearer abc123' }))).toBe('abc123')
  })

  it('scheme 不分大小寫，token 前後空白會去掉', () => {
    expect(bearerToken(req({ Authorization: 'bearer   abc123 ' }))).toBe('abc123')
  })

  it('沒有 Authorization 標頭回 null', () => {
    expect(bearerToken(req())).toBeNull()
  })

  it('不是 Bearer scheme 回 null', () => {
    expect(bearerToken(req({ Authorization: 'Basic abc' }))).toBeNull()
  })

  it('只有 scheme、沒有 token 回 null', () => {
    expect(bearerToken(req({ Authorization: 'Bearer' }))).toBeNull()
    expect(bearerToken(req({ Authorization: 'Bearer    ' }))).toBeNull()
  })
})

describe('readLimitedText', () => {
  it('內容在上限內就回傳文字', async () => {
    expect(await readLimitedText(req({}, 'hello'), 10)).toBe('hello')
  })

  it('剛好等於上限也通過', async () => {
    expect(await readLimitedText(req({}, '12345'), 5)).toBe('12345')
  })

  it('實際內容超過上限回 null', async () => {
    expect(await readLimitedText(req({}, '123456'), 5)).toBeNull()
  })

  it('以位元組而不是字元計算（一個中文字 3 個位元組）', async () => {
    expect(await readLimitedText(req({}, '中中'), 5)).toBeNull()
    expect(await readLimitedText(req({}, '中'), 5)).toBe('中')
  })

  it('Content-Length 宣告超過上限時，不讀內容直接回 null', async () => {
    expect(await readLimitedText(req({ 'Content-Length': '1000' }, 'x'), 10)).toBeNull()
  })
})

describe('readJsonBody', () => {
  it('回傳解析後的 JSON', async () => {
    expect(await readJsonBody(req({}, '{"a":1}'))).toEqual({ a: 1 })
  })

  it('不是 JSON 回 null', async () => {
    expect(await readJsonBody(req({}, 'not json'))).toBeNull()
  })

  it('預設上限 16 KB，超過回 null', async () => {
    expect(await readJsonBody(req({}, JSON.stringify({ s: 'a'.repeat(16 * 1024) })))).toBeNull()
  })

  it('可自訂上限', async () => {
    expect(await readJsonBody(req({}, '{"a":123456}'), 5)).toBeNull()
  })

  it('不檢查型別：陣列照樣回傳，由呼叫端自行判斷', async () => {
    expect(await readJsonBody(req({}, '[1,2]'))).toEqual([1, 2])
  })
})

describe('sameOriginOk', () => {
  const ISSUER = 'https://gateway.test'

  it('沒有 Origin 標頭（非瀏覽器）放行', () => {
    expect(sameOriginOk(req(), ISSUER)).toBe(true)
  })

  it('Origin 等於自己放行', () => {
    expect(sameOriginOk(req({ Origin: ISSUER }), ISSUER)).toBe(true)
  })

  it('Origin 是別的網站就擋下', () => {
    expect(sameOriginOk(req({ Origin: 'https://evil.example' }), ISSUER)).toBe(false)
  })
})

describe('corsOpen', () => {
  it('加上 Access-Control-Allow-Origin: * 並回傳同一個 Response', () => {
    const res = jsonResponse({})
    expect(corsOpen(res)).toBe(res)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
  })
})
