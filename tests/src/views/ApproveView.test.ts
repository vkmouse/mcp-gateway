import { beforeEach, describe, expect, it, vi } from 'vitest'
import { VueQueryPlugin } from '@tanstack/vue-query'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

import ApproveView from '@/views/ApproveView.vue'
import { approveApi, json, makeQueryClient, PENDING, sentJson } from '../helpers'

const REDIRECT = 'https://c.test/cb?code=1&iss=x'

/** 頁面層級的問題（不能繼續核准的原因）。 */
const problem = (w: Awaited<ReturnType<typeof open>>) => w.find('.notice[role="alert"]')

/** 以指定的 query 開啟核准頁（相當於從 /authorize 被導過來）。 */
async function open(query: string) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/approve', component: ApproveView }] })
  await router.push(`/approve${query}`)
  await router.isReady()
  return mount(ApproveView, { global: { plugins: [router, [VueQueryPlugin, { queryClient: makeQueryClient() }]] } })
}

/** 開啟核准頁並等到表單出現。 */
async function openForm(api: Parameters<typeof approveApi>[0] = {}) {
  const fetchMock = approveApi(api)
  const wrapper = await open('?rid=rid1')
  await vi.waitFor(() => expect(wrapper.find('form').exists()).toBe(true))
  return { wrapper, fetchMock }
}

describe('ApproveView', () => {
  const assign = vi.fn()

  beforeEach(() => {
    assign.mockClear()
    vi.stubGlobal('location', { assign })
  })

  describe('不可信的授權請求（?error=）', () => {
    it.each([
      ['unknown_client', '找不到這個 client，請回到 client 重新連線。'],
      ['bad_redirect', 'client 提供的 redirect_uri 沒有註冊過，已拒絕。'],
      ['state_too_long', '授權請求的 state 太長，已拒絕。'],
      ['too_many_pending', '目前待核准的請求太多，請稍後再試。'],
    ])('錯誤碼 %s 顯示對應的說明', async (code, text) => {
      const wrapper = await open(`?error=${code}`)
      expect(problem(wrapper).text()).toBe(text)
    })

    it('不認得的錯誤碼顯示通用說明', async () => {
      const wrapper = await open('?error=something_new')
      expect(problem(wrapper).text()).toBe('授權請求無效。')
    })

    it('錯誤優先：就算同時有 rid（只有手改網址才會發生），也只顯示錯誤，不會出現核准表單', async () => {
      approveApi()
      const wrapper = await open('?rid=rid1&error=bad_redirect')
      await flushPromises()

      expect(problem(wrapper).text()).toContain('沒有註冊過')
      expect(wrapper.find('form').exists()).toBe(false)
    })
  })

  describe('缺少 rid', () => {
    it.each([
      ['完全沒有 query', ''],
      ['rid 是空的', '?rid='],
      ['rid 重複出現（會變成陣列）', '?rid=a&rid=b'],
    ])('%s → 提示從 client 發起連線，不發出任何請求', async (_label, query) => {
      const fetchMock = approveApi()
      const wrapper = await open(query)

      expect(problem(wrapper).text()).toBe('缺少授權請求編號，請從 client 發起連線。')
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe('載入待核准請求', () => {
    it('載入中顯示同樣結構的骨架，沒有表單', async () => {
      approveApi({ pending: () => new Promise<Response>(() => {}) as unknown as Response })
      const wrapper = await open('?rid=rid1')
      expect(wrapper.find('.intro[aria-busy="true"]').exists()).toBe(true)
      expect(wrapper.find('form').exists()).toBe(false)
    })

    it('載入完成後顯示 client 名稱、導向的主機與完整網址、提醒與核准表單', async () => {
      const { wrapper } = await openForm()

      expect(wrapper.find('h1').text()).toBe(`讓 ${PENDING.client_name} 使用你的工具？`)
      expect(wrapper.find('.redirect strong').text()).toBe('claude.ai')
      expect(wrapper.find('.redirect code').text()).toBe(PENDING.redirect_uri)
      expect(wrapper.text()).toContain('只核准你自己剛剛發起的連線。')
      expect(wrapper.find('[aria-busy="true"]').exists()).toBe(false)
    })

    it('請求已過期（404）→ 顯示過期說明，沒有表單', async () => {
      approveApi({ pending: () => json({ error: 'gone' }, 404) })
      const wrapper = await open('?rid=rid1')
      await vi.waitFor(() => expect(problem(wrapper).exists()).toBe(true))

      expect(problem(wrapper).text()).toBe('這個授權請求不存在或已過期，請回到 client 重新發起授權。')
      expect(wrapper.find('form').exists()).toBe(false)
    })

    it('伺服器錯誤 → 顯示錯誤訊息，沒有表單', async () => {
      approveApi({ pending: () => json({}, 500) })
      const wrapper = await open('?rid=rid1')
      await vi.waitFor(() => expect(problem(wrapper).exists()).toBe(true))

      expect(problem(wrapper).text()).toBe('無法讀取授權請求（500）')
      expect(wrapper.find('form').exists()).toBe(false)
    })
  })

  describe('核准表單', () => {
    it('核准頁不再要求輸入密碼', async () => {
      const { wrapper } = await openForm()
      expect(wrapper.find('input').exists()).toBe(false)
    })

    it('按「核准」：成功後導向 client', async () => {
      const { wrapper, fetchMock } = await openForm({ decision: () => json({ status: 'redirect', redirect: REDIRECT }) })

      await wrapper.find('form').trigger('submit')

      await vi.waitFor(() => expect(assign).toHaveBeenCalledWith(REDIRECT))
      expect(sentJson(fetchMock, 1)).toEqual({ request_id: 'rid1', approve: true })
    })

    it('按「拒絕」：送出 approve = false', async () => {
      const { wrapper, fetchMock } = await openForm()

      await wrapper.findAll('button')[1]!.trigger('click')

      await vi.waitFor(() => expect(assign).toHaveBeenCalled())
      expect(sentJson(fetchMock, 1)).toEqual({ request_id: 'rid1', approve: false })
    })

    it('按鈕文字是「核准連線」與「拒絕」', async () => {
      const { wrapper } = await openForm()
      expect(wrapper.findAll('button').map((b) => b.text())).toEqual(['核准連線', '拒絕'])
    })

    it('送出失敗：表單上顯示訊息，可以再試', async () => {
      const { wrapper } = await openForm({ decision: () => json({}, 500) })

      await wrapper.find('form').trigger('submit')
      await vi.waitFor(() => expect(wrapper.find('form p.error').exists()).toBe(true))

      expect(wrapper.find('form p.error').text()).toBe('送出失敗（500）')
      expect(wrapper.findAll('button').every((b) => b.attributes('disabled') === undefined)).toBe(true)
      expect(assign).not.toHaveBeenCalled()
    })

    it('送出期間：兩個按鈕都停用，避免重複送出', async () => {
      let release!: (r: Response) => void
      const { wrapper } = await openForm({ decision: () => new Promise<Response>((r) => (release = r)) })

      await wrapper.find('form').trigger('submit')
      await vi.waitFor(() => expect(wrapper.findAll('button').every((b) => b.attributes('disabled') !== undefined)).toBe(true))

      release(json({}, 500))
      await vi.waitFor(() => expect(wrapper.find('button').attributes('disabled')).toBeUndefined())
    })

    it('成功導向之後：按鈕保持停用（頁面正要離開，不能再按）', async () => {
      const { wrapper } = await openForm({ decision: () => json({ status: 'redirect', redirect: REDIRECT }) })

      await wrapper.find('form').trigger('submit')
      await vi.waitFor(() => expect(assign).toHaveBeenCalled())
      await flushPromises()

      expect(wrapper.findAll('button').every((b) => b.attributes('disabled') !== undefined)).toBe(true)
    })
  })
})
