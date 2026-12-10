import { afterEach, describe, expect, it, vi } from 'vitest'
import { VueQueryPlugin } from '@tanstack/vue-query'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'

import HomeView from '@/views/HomeView.vue'
import { BACKEND, backendApi, json, makeQueryClient, sentJson, STATUS_ONLINE } from '../helpers'

enableAutoUnmount(afterEach)

const endpoint = () => `${window.location.origin}/mcp`
const open = () => mount(HomeView, { global: { plugins: [[VueQueryPlugin, { queryClient: makeQueryClient() }]] } })
const button = (w: VueWrapper, text: string) => w.findAll('button').find((b) => b.text() === text)!
const badge = (w: VueWrapper) => w.find('[role="status"]')

/** 開啟首頁並等清單與第一次連線檢查結束。 */
async function openSettled(opts?: Parameters<typeof backendApi>[0]) {
  const fetchMock = backendApi(opts)
  const wrapper = open()
  await vi.waitFor(() => {
    expect(wrapper.text()).not.toContain('載入中…')
    expect(wrapper.text()).not.toContain('檢查中…')
  })
  return { wrapper, fetchMock }
}

/** 寫入類請求（有帶 method 的那幾次）。 */
const writes = (fetchMock: ReturnType<typeof backendApi>) =>
  fetchMock.mock.calls.flatMap(([url, init], i) => (init?.method ? [{ url, method: init.method, i }] : []))

describe('HomeView', () => {
  it('顯示 MCP 網址並可複製', async () => {
    backendApi()
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const wrapper = open()

    expect(wrapper.find('code').text()).toBe(endpoint())
    await button(wrapper, '複製網址').trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith(endpoint())
    expect(button(wrapper, '已複製')).toBeDefined()
  })

  it('剪貼簿寫入失敗：提示手動選取', async () => {
    backendApi()
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
    const wrapper = open()

    await button(wrapper, '複製網址').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('無法複製，請手動選取網址。')
  })

  it('在線的後端：顯示名稱、網址、狀況與工具數量，路徑圖畫成接通', async () => {
    const { wrapper } = await openSettled()

    expect(badge(wrapper).text()).toBe('已連線')
    expect(wrapper.text()).toContain(BACKEND.url)
    expect(wrapper.text()).toContain('3 個工具')
    expect(wrapper.find('.path').classes()).not.toContain('pending')
  })

  it.each([
    ['offline', '離線'],
    ['timeout', '沒有回應'],
    ['auth', '被拒絕'],
    ['bad_response', '回應異常'],
    ['token_error', 'token 無法讀取'],
    ['disabled', '已停用'],
  ])('狀況 %s：顯示「%s」，路徑圖畫成尚未接通', async (state, label) => {
    const { wrapper } = await openSettled({
      statuses: () => json({ backends: [{ ...STATUS_ONLINE, state, tool_count: null }] }),
    })

    expect(badge(wrapper).text()).toBe(label)
    expect(wrapper.find('.path').classes()).toContain('pending')
  })

  it('查不到狀況：顯示原因與「無法檢查」', async () => {
    const { wrapper } = await openSettled({ statuses: () => json({}, 500) })

    expect(badge(wrapper).text()).toBe('無法檢查')
    expect(wrapper.find('[role="alert"]').text()).toBe('無法取得連線狀況（500）')
  })

  it('清單讀取失敗：顯示原因', async () => {
    const { wrapper } = await openSettled({ backends: () => json({}, 500) })
    expect(wrapper.find('[role="alert"]').text()).toBe('無法讀取後端清單（500）')
  })

  it('沒有後端時說明', async () => {
    const { wrapper } = await openSettled({
      backends: () => json({ backends: [] }),
      statuses: () => json({ backends: [] }),
    })
    expect(wrapper.text()).toContain('還沒有任何後端。')
  })

  it('新增後端：送出欄位，成功後關閉表單', async () => {
    const { wrapper, fetchMock } = await openSettled()
    await button(wrapper, '新增後端').trigger('click')
    await wrapper.find('input[name="name"]').setValue('docs')
    await wrapper.find('input[name="url"]').setValue('https://a.example/mcp/docs')
    await wrapper.find('input[name="token"]').setValue('secret')
    await wrapper.find('form').trigger('submit')

    await vi.waitFor(() => expect(wrapper.find('form').exists()).toBe(false))
    const [sent] = writes(fetchMock)
    expect(sent).toMatchObject({ url: '/api/backends', method: 'POST' })
    expect(sentJson(fetchMock, sent!.i)).toEqual({ name: 'docs', url: 'https://a.example/mcp/docs', token: 'secret' })
  })

  it('儲存失敗：表單留著並顯示伺服器的說明', async () => {
    const { wrapper } = await openSettled({ write: () => json({ message: '已經有同名的後端。' }, 409) })
    await button(wrapper, '新增後端').trigger('click')
    await wrapper.find('form').trigger('submit')

    await vi.waitFor(() => expect(wrapper.find('form [role="alert"]').text()).toBe('已經有同名的後端。'))
  })

  it('編輯：token 留空照樣送出（代表不變更）', async () => {
    const { wrapper, fetchMock } = await openSettled()
    await button(wrapper, '編輯').trigger('click')
    expect(wrapper.find('input[name="name"]').exists()).toBe(false)
    await wrapper.find('form').trigger('submit')

    await vi.waitFor(() => expect(wrapper.find('form').exists()).toBe(false))
    const [sent] = writes(fetchMock)
    expect(sent).toMatchObject({ url: '/api/backends/github', method: 'PUT' })
    expect(sentJson(fetchMock, sent!.i)).toEqual({ url: BACKEND.url, token: '' })
  })

  it('停用：只送 enabled', async () => {
    const { wrapper, fetchMock } = await openSettled()
    await button(wrapper, '停用').trigger('click')

    await vi.waitFor(() => expect(writes(fetchMock)).toHaveLength(1))
    expect(sentJson(fetchMock, writes(fetchMock)[0]!.i)).toEqual({ enabled: false })
  })

  it('刪除要再確認一次', async () => {
    const { wrapper, fetchMock } = await openSettled()
    await button(wrapper, '刪除').trigger('click')
    expect(writes(fetchMock)).toHaveLength(0)

    await button(wrapper, '確定刪除').trigger('click')

    await vi.waitFor(() => expect(writes(fetchMock)).toHaveLength(1))
    expect(writes(fetchMock)[0]).toMatchObject({ url: '/api/backends/github', method: 'DELETE' })
  })
})
