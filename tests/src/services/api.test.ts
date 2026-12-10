import { afterEach, describe, expect, it } from 'vitest'

import { fetchPending, createBackend, updateBackend, deleteBackend, fetchBackendStatuses, GoneError, postDecision } from '@/services/api'
import { json, PENDING, stubFetch, sentJson, STATUS_ONLINE } from '../helpers'

describe('fetchPending', () => {
  it('回傳核准頁要顯示的資訊', async () => {
    stubFetch(() => json(PENDING))
    expect(await fetchPending('rid1')).toEqual(PENDING)
  })

  it('request_id 會做網址編碼', async () => {
    const fetchMock = stubFetch(() => json(PENDING))
    await fetchPending('a b&c=d/e')
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/authorize/pending?rid=a%20b%26c%3Dd%2Fe')
  })

  it('404 代表請求不存在或已過期 → GoneError', async () => {
    stubFetch(() => json({ error: 'gone' }, 404))
    const err = await fetchPending('x').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(GoneError)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toBe('授權請求不存在或已過期')
  })

  it('其他錯誤狀態 → 一般 Error，訊息帶狀態碼', async () => {
    stubFetch(() => json({}, 500))
    const err = await fetchPending('x').catch((e: unknown) => e)
    expect(err).not.toBeInstanceOf(GoneError)
    expect((err as Error).message).toBe('無法讀取授權請求（500）')
  })

  it('斷線時 fetch 的例外原樣往外丟', async () => {
    stubFetch(() => {
      throw new TypeError('Failed to fetch')
    })
    await expect(fetchPending('x')).rejects.toThrow('Failed to fetch')
  })
})

describe('postDecision', () => {
  const redirect = 'https://c.test/cb?code=1'

  it('以 JSON POST 到 /api/authorize/decision', async () => {
    const fetchMock = stubFetch(() => json({ status: 'redirect', redirect }))
    await postDecision('rid1', true)

    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/api/authorize/decision')
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(sentJson(fetchMock, 0)).toEqual({ request_id: 'rid1', approve: true })
  })

  it('拒絕時 approve 為 false', async () => {
    const fetchMock = stubFetch(() => json({ status: 'redirect', redirect }))
    await postDecision('rid1', false)
    expect(sentJson(fetchMock, 0)).toEqual({ request_id: 'rid1', approve: false })
  })

  it('200 → 回要導向的網址', async () => {
    stubFetch(() => json({ status: 'redirect', redirect }))
    expect(await postDecision('r', true)).toEqual({ status: 'redirect', redirect })
  })

  it('410 → gone', async () => {
    stubFetch(() => json({ status: 'gone' }, 410))
    expect(await postDecision('r', true)).toEqual({ status: 'gone' })
  })

  it.each([400, 403, 415, 429, 500, 503])('其他狀態 %s → 丟 Error，訊息帶狀態碼', async (status) => {
    stubFetch(() => json({}, status))
    await expect(postDecision('r', true)).rejects.toThrow(`送出失敗（${status}）`)
  })

  it('斷線時 fetch 的例外原樣往外丟', async () => {
    stubFetch(() => {
      throw new TypeError('Failed to fetch')
    })
    await expect(postDecision('r', true)).rejects.toThrow('Failed to fetch')
  })
})

describe('access token 過期（401）', () => {
  const stubSession = (refreshStatus: number) => {
    localStorage.setItem('CF_ACCESS_CLIENT_ID', 'id')
    localStorage.setItem('CF_ACCESS_CLIENT_SECRET', 'secret')
    let refreshed = false
    return stubFetch((url) => {
      if (url === '/api/auth/refresh') {
        refreshed = refreshStatus === 200
        return json({}, refreshStatus)
      }
      return refreshed ? json(PENDING) : json({ error: 'login_required' }, 401)
    })
  }

  afterEach(() => localStorage.clear())

  it('換到新的就重試一次並成功', async () => {
    const fetchMock = stubSession(200)
    expect(await fetchPending('r')).toEqual(PENDING)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('換不到就請使用者重新登入', async () => {
    stubSession(401)
    await expect(fetchPending('r')).rejects.toThrow('登入已失效')
  })
})

describe('Access Service Token', () => {
  afterEach(() => localStorage.clear())

  it('有存憑證：每次 /api/* 呼叫都帶 CF-Access header，並送出 cookie', async () => {
    localStorage.setItem('CF_ACCESS_CLIENT_ID', 'id')
    localStorage.setItem('CF_ACCESS_CLIENT_SECRET', 'secret')
    const fetchMock = stubFetch(() => json(PENDING))
    await fetchPending('r')

    const init = fetchMock.mock.calls[0]![1]!
    expect(init.credentials).toBe('include')
    expect(init.headers).toEqual({ 'CF-Access-Client-Id': 'id', 'CF-Access-Client-Secret': 'secret' })
  })

  it('沒存憑證：照樣送出請求，不帶 CF-Access header', async () => {
    const fetchMock = stubFetch(() => json(PENDING))
    await fetchPending('r')
    expect(fetchMock.mock.calls[0]![1]!.headers).toEqual({})
  })
})

describe('fetchBackendStatuses', () => {
  it('回傳各後端的狀況', async () => {
    const fetchMock = stubFetch(() => json({ backends: [STATUS_ONLINE] }))

    expect(await fetchBackendStatuses()).toEqual([STATUS_ONLINE])
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/backends/status')
  })

  it('錯誤狀態 → Error，訊息帶狀態碼', async () => {
    stubFetch(() => json({ error: 'server_misconfigured' }, 500))
    await expect(fetchBackendStatuses()).rejects.toThrow('無法取得連線狀況（500）')
  })
})

describe('後端管理', () => {
  it('名稱放進路徑前先編碼；寫入帶 JSON', async () => {
    const fetchMock = stubFetch(() => json({}))
    await updateBackend('a/b', { enabled: false })
    await deleteBackend('docs')

    expect(fetchMock.mock.calls.map((c) => [c[0], c[1]?.method])).toEqual([
      ['/api/backends/a%2Fb', 'PUT'],
      ['/api/backends/docs', 'DELETE'],
    ])
    expect(sentJson(fetchMock, 0)).toEqual({ enabled: false })
  })

  it('寫入失敗：優先用伺服器的說明，沒有就用狀態碼', async () => {
    stubFetch(() => json({ message: '名稱不合法' }, 400))
    await expect(createBackend({ name: 'x', url: 'u', token: 't' })).rejects.toThrow('名稱不合法')
    stubFetch(() => new Response('oops', { status: 500 }))
    await expect(deleteBackend('x')).rejects.toThrow('操作失敗（500）')
  })
})
