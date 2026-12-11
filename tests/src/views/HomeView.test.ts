import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, type VueWrapper } from '@vue/test-utils'

import { shortDateTime } from '@/utils/format'
import { BACKEND, backendApi, CLIENT, json, openPage, STATUS_ONLINE } from '../helpers'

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
    expect(page.wrapper.text()).not.toContain('檢查連線中…')
  })
  return { ...page, fetchMock }
}

describe('HomeView', () => {
  it('連線網址：整塊是一顆按鈕，點一下就複製並顯示「已複製」', async () => {
    backendApi()
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const { wrapper } = await openPage('/')

    const block = wrapper.find('button.endpoint')
    expect(block.find('code').text()).toBe(endpoint())
    expect(block.attributes('aria-label')).toBe(`複製連線網址：${endpoint()}`)
    expect(block.text()).toContain('在客戶端新增 connector 時填入這個網址。')

    await block.trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith(endpoint())
    expect(block.classes()).toContain('copied')
    expect(block.text()).toContain('已複製')
    expect(block.find('[aria-live="polite"]').text()).toBe('已複製')
  })

  it('「已複製」過一會兒會恢復成原本的說明', async () => {
    backendApi()
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { wrapper } = await openPage('/')

    await wrapper.find('button.endpoint').trigger('click')
    await flushPromises()
    expect(wrapper.find('button.endpoint').classes()).toContain('copied')

    await vi.advanceTimersByTimeAsync(1700)
    expect(wrapper.find('button.endpoint').classes()).not.toContain('copied')
    expect(wrapper.find('button.endpoint').text()).toContain('在客戶端新增 connector 時填入這個網址。')
    vi.useRealTimers()
  })

  it('剪貼簿寫入失敗：選取網址文字，提示用鍵盤複製', async () => {
    backendApi()
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
    const { wrapper } = await openPage('/')

    await wrapper.find('button.endpoint').trigger('click')
    await flushPromises()

    expect(wrapper.find('button.endpoint [role="alert"]').text()).toBe('請按 Ctrl+C（Mac 為 ⌘C）複製。')
    expect(wrapper.find('button.endpoint').classes()).not.toContain('copied')
  })

  it('畫面上的第一個標題是看不見的「總覽」，不再有宣傳標語與連線路徑圖', async () => {
    backendApi()
    const { wrapper } = await openPage('/')

    expect(wrapper.find('h1').text()).toBe('總覽')
    expect(wrapper.find('h1').classes()).toContain('visually-hidden')
    expect(wrapper.text()).not.toContain('一個網址，連到所有工具')
    expect(wrapper.find('.path').exists()).toBe(false)
  })

  it('載入中顯示骨架列，不顯示空清單的說明', async () => {
    backendApi({ backends: () => new Promise<Response>(() => {}) as unknown as Response })
    const { wrapper } = await openPage('/')

    expect(wrapper.find('.list[aria-busy="true"]').exists()).toBe(true)
    expect(wrapper.findAll('.row.is-skeleton')).toHaveLength(3)
    expect(wrapper.text()).not.toContain('還沒有後端')
  })

  it('在線的後端：一列顯示名稱、主機、狀況與工具數量', async () => {
    const { wrapper } = await openSettled()

    const row = wrapper.find('a.row')
    expect(row.text()).toContain(BACKEND.name)
    expect(row.text()).toContain('adapter.example.com')
    expect(rowLabel(wrapper).text()).toBe('已連線')
    expect(row.text()).toContain('3 個工具')
    expect(wrapper.text()).toContain('1 / 1 已連線')
  })

  it.each([
    ['offline', '離線'],
    ['timeout', '沒有回應'],
    ['auth', '被拒絕'],
    ['bad_response', '回應異常'],
    ['token_error', 'token 無法讀取'],
    ['disabled', '已停用'],
  ])('狀況 %s：顯示「%s」、不顯示工具數量', async (state, label) => {
    const { wrapper } = await openSettled({
      statuses: () => json({ backends: [{ ...STATUS_ONLINE, state, tool_count: null }] }),
    })

    expect(rowLabel(wrapper).text()).toBe(label)
    expect(wrapper.find('.row-meta').text()).toBe('')
  })

  it('查不到狀況：每列顯示「無法檢查」，底下說明原因', async () => {
    const { wrapper } = await openSettled({ statuses: () => json({}, 500) })

    expect(rowLabel(wrapper).text()).toBe('無法檢查')
    expect(wrapper.find('.foot [role="alert"]').text()).toBe('無法取得連線狀況（500）')
  })

  it('清單讀取失敗：顯示原因，請使用者重新整理', async () => {
    const { wrapper } = await openSettled({ backends: () => json({}, 500) })
    expect(wrapper.find('.list [role="alert"] .error').text()).toBe('無法讀取後端清單（500）。重新整理頁面再試一次。')
    expect(wrapper.find('.list [role="alert"] button').exists()).toBe(false)
  })

  it('沒有後端時說明下一步', async () => {
    const { wrapper } = await openSettled({
      backends: () => json({ backends: [] }),
      statuses: () => json({ backends: [] }),
    })
    expect(wrapper.text()).toContain('還沒有後端。新增後，它的工具會出現在客戶端。')
  })

  const callsTo = (fetchMock: ReturnType<typeof backendApi>, path: string) =>
    fetchMock.mock.calls.filter(([url]) => url === path).length
  const PATHS = ['/api/backends', '/api/backends/status', '/api/clients']

  it('客戶端清單：顯示名稱、回呼主機與最後換發時間', async () => {
    const { wrapper } = await openSettled()

    const row = wrapper.find('.clients .row')
    expect(row.text()).toContain('Claude')
    expect(row.text()).toContain('claude.ai')
    expect(row.text()).toContain('最後換發')
    expect(row.text()).toContain(shortDateTime(CLIENT.last_issued_at))
    expect(wrapper.text()).toContain('換發 token 的時間，可以用來推估最近一次使用。')
  })

  it('兩張清單的列用同一組四欄，文字左右緣才會對齊', async () => {
    const { wrapper } = await openSettled()

    for (const row of [wrapper.find('.list:not(.clients) .row'), wrapper.find('.clients .row')]) {
      expect(row.element.children).toHaveLength(4)
      expect(row.find('.row-main').exists()).toBe(true)
      expect(row.find('.row-side .row-label').exists()).toBe(true)
      expect(row.find('.row-side .row-meta').exists()).toBe(true)
    }
  })

  it('沒有客戶端時說明怎麼讓它出現', async () => {
    const { wrapper } = await openSettled({ clients: () => json({ clients: [] }) })
    expect(wrapper.text()).toContain('還沒有客戶端完成授權。在客戶端新增 connector 並核准後，會出現在這裡。')
  })

  it('載入後不會自動重抓：過了很久、回到分頁、重新連線、換頁回來都不會；也沒有更新按鈕', async () => {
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
    expect(wrapper.findAll('button').some((b) => b.text().includes('更新'))).toBe(false)
    expect(wrapper.text()).not.toContain('資料不會自動更新')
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

describe('HomeView：客戶端設定', () => {
  const dialog = (w: VueWrapper) => w.find('dialog.client-dialog')
  const confirmDialog = (w: VueWrapper) => w.find('dialog:not(.client-dialog)')
  const isOpen = (d: ReturnType<typeof dialog>) => (d.element as HTMLDialogElement).open
  const input = (w: VueWrapper) => dialog(w).find('input')
  const save = (w: VueWrapper) => dialog(w).find('button[type="submit"]')

  /** 開啟首頁並點客戶端那一列。寫入成功後清單改回 after。 */
  async function openDialog(opts: { write?: () => Response; after?: unknown[] } = {}) {
    let clients: unknown[] = [CLIENT]
    const page = await openSettled({
      clients: () => json({ clients }),
      write: () => {
        const res = opts.write?.() ?? json({})
        if (res.ok && opts.after) clients = opts.after
        return res
      },
    })
    await page.wrapper.find('.clients button.row').trigger('click')
    await flushPromises()
    return page
  }
  const writes = (fetchMock: Awaited<ReturnType<typeof openDialog>>['fetchMock']) =>
    fetchMock.mock.calls.filter(([, init]) => init?.method).map(([url, init]) => [String(url), init!.method, init!.body])

  it('點整列開啟，帶入目前名稱與來源；沒改或空白不能儲存', async () => {
    const { wrapper } = await openDialog()

    expect(isOpen(dialog(wrapper))).toBe(true)
    expect(input(wrapper).element.value).toBe('Claude')
    expect(dialog(wrapper).text()).toContain('claude.ai')
    expect(save(wrapper).attributes('disabled')).toBeDefined()
    await input(wrapper).setValue('   ')
    expect(save(wrapper).attributes('disabled')).toBeDefined()
    await input(wrapper).setValue(' Claude ')
    expect(save(wrapper).attributes('disabled')).toBeDefined()
  })

  it('改名成功：送出去掉前後空白的名稱，關閉對話框，清單顯示新名稱', async () => {
    const { wrapper, fetchMock } = await openDialog({ after: [{ ...CLIENT, client_name: '工作用' }] })

    await input(wrapper).setValue(' 工作用 ')
    await dialog(wrapper).find('form').trigger('submit')
    await flushPromises()

    expect(writes(fetchMock)).toEqual([['/api/clients/client-1', 'PUT', JSON.stringify({ client_name: '工作用' })]])
    await vi.waitFor(() => expect(isOpen(dialog(wrapper))).toBe(false))
    expect(wrapper.find('.clients .row-title').text()).toBe('工作用')
  })

  it('改名失敗：顯示伺服器的說明，對話框不關', async () => {
    const { wrapper } = await openDialog({ write: () => json({ message: '名稱最多 100 個字。' }, 400) })

    await input(wrapper).setValue('x')
    await dialog(wrapper).find('form').trigger('submit')
    await flushPromises()

    await vi.waitFor(() => expect(dialog(wrapper).find('[role="alert"]').text()).toBe('名稱最多 100 個字。'))
    expect(isOpen(dialog(wrapper))).toBe(true)
  })

  it('取消與 Esc 都不送出任何請求', async () => {
    const { wrapper, fetchMock } = await openDialog()

    await button(wrapper, '取消').trigger('click')
    expect(isOpen(dialog(wrapper))).toBe(false)

    await wrapper.find('.clients button.row').trigger('click')
    await flushPromises()
    await dialog(wrapper).trigger('cancel')
    await flushPromises()

    expect(isOpen(dialog(wrapper))).toBe(false)
    expect(writes(fetchMock)).toEqual([])
  })

  it('解除綁定要再確認；在確認框取消，只關確認框', async () => {
    const { wrapper, fetchMock } = await openDialog()

    await dialog(wrapper).find('.button-danger').trigger('click')
    await flushPromises()
    expect(isOpen(confirmDialog(wrapper))).toBe(true)
    expect(confirmDialog(wrapper).text()).toContain('解除「Claude」的綁定？')

    await confirmDialog(wrapper).find('button').trigger('click')
    await flushPromises()

    expect(isOpen(confirmDialog(wrapper))).toBe(false)
    expect(isOpen(dialog(wrapper))).toBe(true)
    expect(writes(fetchMock)).toEqual([])
  })

  it('確認解除綁定：兩個對話框都關閉，該列消失', async () => {
    const { wrapper, fetchMock } = await openDialog({ after: [] })

    await dialog(wrapper).find('.button-danger').trigger('click')
    await flushPromises()
    await confirmDialog(wrapper).find('.button-danger-solid').trigger('click')
    await flushPromises()

    expect(writes(fetchMock)).toEqual([['/api/clients/client-1', 'DELETE', undefined]])
    await vi.waitFor(() => expect(isOpen(dialog(wrapper))).toBe(false))
    expect(isOpen(confirmDialog(wrapper))).toBe(false)
    expect(wrapper.find('.clients button.row').exists()).toBe(false)
  })
})
