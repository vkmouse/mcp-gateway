import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'

import { useApprove } from '@/composables/useApprove'
import { approveApi, json, PENDING, sentJson, withSetup } from '../helpers'

const REDIRECT = 'https://c.test/cb?code=1&iss=x'

describe('useApprove', () => {
  const assign = vi.fn()

  beforeEach(() => {
    assign.mockClear()
    vi.stubGlobal('location', { assign })
  })

  /** 建立 composable 並等第一次查詢結束。 */
  async function setup(api: Parameters<typeof approveApi>[0] = {}) {
    const fetchMock = approveApi(api)
    const approve = withSetup(() => useApprove('rid1'))
    await vi.waitFor(() => expect(approve.loading.value).toBe(false))
    return { approve, fetchMock }
  }

  describe('載入待核准請求', () => {
    it('一開始是載入中，載入後有資料', async () => {
      approveApi()
      const approve = withSetup(() => useApprove('rid1'))
      expect(approve.loading.value).toBe(true)
      expect(approve.view.value).toBeUndefined()

      await vi.waitFor(() => expect(approve.loading.value).toBe(false))
      expect(approve.view.value).toEqual(PENDING)
      expect(approve.expired.value).toBe(false)
      expect(approve.loadError.value).toBeNull()
    })

    it('用 request_id 去查', async () => {
      const { fetchMock } = await setup()
      expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/authorize/pending?rid=rid1')
    })

    it('404：判定為已過期，而且不重試（重試沒有意義）', async () => {
      const { approve, fetchMock } = await setup({ pending: () => json({ error: 'gone' }, 404) })

      expect(approve.expired.value).toBe(true)
      expect(approve.loadError.value).toBeNull()
      expect(approve.view.value).toBeUndefined()
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('其他錯誤：重試一次，仍失敗才顯示錯誤訊息', async () => {
      const { approve, fetchMock } = await setup({ pending: () => json({}, 500) })

      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(approve.loadError.value).toBe('無法讀取授權請求（500）')
      expect(approve.expired.value).toBe(false)
    })

    it('重試成功就恢復正常，不顯示錯誤', async () => {
      let calls = 0
      const { approve } = await setup({ pending: () => (++calls === 1 ? json({}, 500) : json(PENDING)) })

      expect(approve.view.value).toEqual(PENDING)
      expect(approve.loadError.value).toBeNull()
    })
  })

  describe('送出核准 / 拒絕', () => {
    it('核准：送出 request_id 與 approve', async () => {
      const { approve, fetchMock } = await setup()
      approve.submit(true)
      await flushPromises()

      expect(sentJson(fetchMock, 1)).toEqual({ request_id: 'rid1', approve: true })
    })

    it('拒絕：approve 為 false', async () => {
      const { approve, fetchMock } = await setup()
      approve.submit(false)
      await flushPromises()

      expect(sentJson(fetchMock, 1)).toEqual({ request_id: 'rid1', approve: false })
    })

    it('成功：標記完成、沒有訊息，並導向 client 的 redirect_uri', async () => {
      const { approve } = await setup({ decision: () => json({ status: 'redirect', redirect: REDIRECT }) })
      approve.submit(true)
      await vi.waitFor(() => expect(assign).toHaveBeenCalledWith(REDIRECT))

      expect(approve.done.value).toBe(true)
      expect(approve.message.value).toBeNull()
    })

    describe('失敗時顯示訊息，不導向', () => {
      const failWith = async (decision: () => Response | Promise<Response>) => {
        const { approve } = await setup({ decision })
        approve.submit(true)
        await vi.waitFor(() => expect(approve.message.value).not.toBeNull())
        expect(assign).not.toHaveBeenCalled()
        expect(approve.done.value).toBe(false)
        return approve.message.value
      }

      it('登入失效而且換不到新的 token', async () => {
        expect(await failWith(() => json({}, 401))).toBe('登入已失效，請重新整理頁面再登入。')
      })

      it('請求已過期或被處理過', async () => {
        expect(await failWith(() => json({}, 410))).toBe('這個授權請求已經過期或被處理過，請回到 client 重新發起授權。')
      })

      it('伺服器錯誤：顯示錯誤訊息', async () => {
        expect(await failWith(() => json({}, 500))).toBe('送出失敗（500）')
      })

      it('斷線：顯示例外的訊息', async () => {
        expect(
          await failWith(() => {
            throw new TypeError('Failed to fetch')
          }),
        ).toBe('Failed to fetch')
      })

      it('丟出的不是 Error 物件：轉成字串', async () => {
        expect(
          await failWith(() => {
            throw 'boom'
          }),
        ).toBe('boom')
      })
    })

    it('送出期間 busy 為 true，結束後恢復', async () => {
      let release!: (r: Response) => void
      const { approve } = await setup({ decision: () => new Promise<Response>((r) => (release = r)) })

      expect(approve.busy.value).toBe(false)
      approve.submit(true)
      await vi.waitFor(() => expect(approve.busy.value).toBe(true))

      release(json({}, 500))
      await vi.waitFor(() => expect(approve.busy.value).toBe(false))
    })

    it('再次送出前會先清掉上一次的訊息', async () => {
      let release!: (r: Response) => void
      let first = true
      const { approve } = await setup({
        decision: () => {
          if (first) {
            first = false
            return json({}, 500)
          }
          return new Promise<Response>((r) => (release = r))
        },
      })

      approve.submit(true)
      await vi.waitFor(() => expect(approve.message.value).toBe('送出失敗（500）'))

      approve.submit(true)
      expect(approve.message.value).toBeNull()

      await vi.waitFor(() => expect(release).toBeTypeOf('function')) // 等第二次請求真的送出
      release(json({ status: 'redirect', redirect: REDIRECT }))
      await vi.waitFor(() => expect(assign).toHaveBeenCalled())
    })
  })
})
