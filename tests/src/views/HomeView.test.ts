import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, type VueWrapper } from '@vue/test-utils'

import { BACKEND, backendApi, FRONTEND, json, openPage, STATUS_ONLINE } from '../helpers'

enableAutoUnmount(afterEach)

const endpoint = () => `${window.location.origin}/mcp`
const button = (w: VueWrapper, text: string) => w.findAll('button').find((b) => b.text() === text)!
const rowLabel = (w: VueWrapper) => w.find('.row-label')

/** 開啟首頁並等清單與第一次連線檢查結束。 */
async function openSettled(opts?: Parameters<typeof backendApi>[0]) {
  const fetchMock = backendApi(opts)
  const page = await openPage('/')
  await vi.waitFor(() => {
    expect(page.wrapper.find('[aria-busy="true"]').exists()).toBe(false)
    expect(page.wrapper.text()).not.toContain('正在檢查連線狀況…')
  })
  return { ...page, fetchMock }
}

describe('HomeView', () => {
  it('顯示 MCP 網址並可複製', async () => {
    backendApi()
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const { wrapper } = await openPage('/')

    expect(wrapper.find('code').text()).toBe(endpoint())
    await button(wrapper, '複製網址').trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith(endpoint())
    expect(button(wrapper, '已複製')).toBeDefined()
  })

  it('剪貼簿寫入失敗：提示手動選取', async () => {
    backendApi()
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
    const { wrapper } = await openPage('/')

    await button(wrapper, '複製網址').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('無法複製，請手動選取。')
  })

  it('載入中顯示骨架列，不顯示空清單的說明', async () => {
    backendApi({ backends: () => new Promise<Response>(() => {}) as unknown as Response })
    const { wrapper } = await openPage('/')

    expect(wrapper.find('.list[aria-busy="true"]').exists()).toBe(true)
    expect(wrapper.findAll('.row.is-skeleton')).toHaveLength(3)
    expect(wrapper.text()).not.toContain('還沒有後端')
  })

  it('在線的後端：一列顯示名稱、主機、狀況與工具數量，路徑圖畫成接通', async () => {
    const { wrapper } = await openSettled()

    const row = wrapper.find('a.row')
    expect(row.text()).toContain(BACKEND.name)
    expect(row.text()).toContain('adapter.example.com')
    expect(rowLabel(wrapper).text()).toBe('已連線')
    expect(row.text()).toContain('3 個工具')
    expect(wrapper.text()).toContain('1 / 1 已連線')
    expect(wrapper.find('.path').classes()).not.toContain('pending')
  })

  it.each([
    ['offline', '離線'],
    ['timeout', '沒有回應'],
    ['auth', '被拒絕'],
    ['bad_response', '回應異常'],
    ['token_error', 'token 無法讀取'],
    ['disabled', '已停用'],
  ])('狀況 %s：顯示「%s」、不顯示工具數量，路徑圖畫成尚未接通', async (state, label) => {
    const { wrapper } = await openSettled({
      statuses: () => json({ backends: [{ ...STATUS_ONLINE, state, tool_count: null }] }),
    })

    expect(rowLabel(wrapper).text()).toBe(label)
    expect(wrapper.find('.row-meta').text()).toBe('')
    expect(wrapper.find('.path').classes()).toContain('pending')
  })

  it('查不到狀況：每列顯示「無法檢查」，底下說明原因', async () => {
    const { wrapper } = await openSettled({ statuses: () => json({}, 500) })

    expect(rowLabel(wrapper).text()).toBe('無法檢查')
    expect(wrapper.find('.foot [role="alert"]').text()).toBe('無法取得連線狀況（500）')
  })

  it('清單讀取失敗：顯示原因，可以重試', async () => {
    let fail = true
    const { wrapper } = await openSettled({ backends: () => (fail ? json({}, 500) : json({ backends: [BACKEND] })) })
    expect(wrapper.find('.list [role="alert"] .error').text()).toBe('無法讀取後端清單（500）')

    fail = false
    await button(wrapper, '重試').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('a.row').exists()).toBe(true))
  })

  it('沒有後端時說明下一步', async () => {
    const { wrapper } = await openSettled({
      backends: () => json({ backends: [] }),
      statuses: () => json({ backends: [] }),
    })
    expect(wrapper.text()).toContain('還沒有後端。新增一個，AI 助理才有工具可用。')
  })

  const callsTo = (fetchMock: ReturnType<typeof backendApi>, path: string) =>
    fetchMock.mock.calls.filter(([url]) => url === path).length
  const PATHS = ['/api/backends', '/api/backends/status', '/api/frontends']

  it('前端清單：顯示名稱、來源與最後使用時間；沒有紀錄時照實說', async () => {
    const { wrapper } = await openSettled({
      frontends: () => json({ frontends: [FRONTEND, { ...FRONTEND, id: 'c2', name: 'ChatGPT', last_used_at: null }] }),
    })

    const rows = wrapper.findAll('.frontends .row')
    expect(rows[0]!.text()).toContain('Claude')
    expect(rows[0]!.text()).toContain('claude.ai')
    expect(rows[0]!.text()).toContain(new Date(FRONTEND.last_used_at * 1000).toLocaleString('zh-TW', { hour12: false }))
    expect(rows[1]!.text()).toContain('尚無紀錄')
  })

  it('只有按「更新」才重抓：過了很久、回到分頁、重新連線、換頁回來都不會', async () => {
    // 開畫面前就裝假時鐘，畫面掛載時若排了定時更新才攔得到
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { wrapper, router, fetchMock } = await openSettled()

    await vi.advanceTimersByTimeAsync(10 * 60_000)
    window.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
    window.dispatchEvent(new Event('offline'))
    window.dispatchEvent(new Event('online'))
    await router.push('/backends/github')
    await router.push('/')
    await flushPromises()

    for (const path of PATHS) expect(callsTo(fetchMock, path)).toBe(1)

    await button(wrapper, '更新').trigger('click')
    await vi.waitFor(() => {
      for (const path of PATHS) expect(callsTo(fetchMock, path)).toBe(2)
    })
    vi.useRealTimers()
  })

  it('點一列進入該後端的內頁；「新增後端」進入新增頁', async () => {
    const { wrapper, router } = await openSettled()

    await wrapper.find('a.row').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/backends/github'))

    await router.push('/')
    await vi.waitFor(() => expect(wrapper.find('a.button-primary').exists()).toBe(true))
    await wrapper.find('a.button-primary').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('backend-new'))
  })
})
