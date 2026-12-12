import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, type VueWrapper } from '@vue/test-utils'

import { timeText } from '@/utils/format'
import { BACKEND, backendApi, json, openPage, sentJson, STATUS_ONLINE, TOOL_LIST } from '../helpers'

enableAutoUnmount(afterEach)

const button = (w: VueWrapper, text: string) => w.findAll('button').find((b) => b.text() === text)!
const writes = (fetchMock: ReturnType<typeof backendApi>) =>
  fetchMock.mock.calls.flatMap(([url, init], i) => (init?.method ? [{ url, method: init.method, i }] : []))

const toolRequests = (fetchMock: ReturnType<typeof backendApi>) =>
  fetchMock.mock.calls.map(([url]) => String(url)).filter((u) => u.endsWith('/tools'))

/** 開啟 github 的內頁並等清單與連線狀況回來。 */
async function openSettled(opts?: Parameters<typeof backendApi>[0], name = 'github') {
  const fetchMock = backendApi(opts)
  const page = await openPage(`/backends/${name}`)
  await vi.waitFor(() => {
    expect(page.wrapper.find('[aria-busy="true"]').exists()).toBe(false)
    expect(page.wrapper.text()).not.toContain('正在檢查連線狀況…')
  })
  return { ...page, fetchMock }
}

describe('BackendView', () => {
  it('顯示名稱、工具前綴、狀況與回應時間', async () => {
    const { wrapper } = await openSettled()

    expect(wrapper.find('h1').text()).toBe('github')
    expect(wrapper.text()).toContain(BACKEND.url)
    expect(wrapper.find('[role="status"]').text()).toBe('已連線')
    expect(wrapper.find('.detail').text()).toBe('回應 42 ms')
  })

  it('離線：狀況說明換成處理建議', async () => {
    const { wrapper } = await openSettled({ statuses: () => json({ backends: [{ ...STATUS_ONLINE, state: 'offline' }] }) })

    expect(wrapper.find('[role="status"]').text()).toBe('離線')
    expect(wrapper.find('.detail').text()).toContain('連不到這個後端')
  })

  it('找不到這個名稱：說明可能已被刪除', async () => {
    const { wrapper } = await openSettled({}, 'nope')
    expect(wrapper.text()).toContain('找不到名為「nope」的後端')
    expect(wrapper.find('form').exists()).toBe(false)
  })

  it('編輯：沒改任何欄位時不能儲存；改了網址、token 留空（代表不變更）就送出並回到首頁', async () => {
    const { wrapper, fetchMock, router } = await openSettled()
    expect(wrapper.find('input[name="name"]').exists()).toBe(false)
    expect(button(wrapper, '儲存').attributes('disabled')).toBeDefined()

    await wrapper.find('input[name="url"]').setValue('https://b.example/mcp/github')
    await wrapper.find('form').trigger('submit')

    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('home'))
    const [sent] = writes(fetchMock)
    expect(sent).toMatchObject({ url: '/api/backends/github', method: 'PUT' })
    expect(sentJson(fetchMock, sent!.i)).toEqual({ url: 'https://b.example/mcp/github', token: '' })
  })

  it('停用：只送 enabled，留在內頁', async () => {
    const { wrapper, fetchMock, router } = await openSettled()
    await button(wrapper, '停用後端').trigger('click')

    await vi.waitFor(() => expect(writes(fetchMock)).toHaveLength(1))
    expect(sentJson(fetchMock, writes(fetchMock)[0]!.i)).toEqual({ enabled: false })
    expect(router.currentRoute.value.name).toBe('backend')
  })

  it('停用失敗：在狀況卡上顯示原因', async () => {
    const { wrapper } = await openSettled({ write: () => json({ message: '後端不存在。' }, 404) })
    await button(wrapper, '停用後端').trigger('click')

    await vi.waitFor(() => expect(wrapper.find('.detail').text()).toBe('後端不存在。'))
  })

  it('刪除要在對話框再確認一次；取消不送出', async () => {
    const { wrapper, fetchMock } = await openSettled()

    await button(wrapper, '刪除後端').trigger('click')
    expect(wrapper.find('dialog').attributes('open')).toBeDefined()
    expect(writes(fetchMock)).toHaveLength(0)

    await wrapper.findAll('dialog button').find((b) => b.text() === '取消')!.trigger('click')
    expect(wrapper.find('dialog').attributes('open')).toBeUndefined()
    expect(writes(fetchMock)).toHaveLength(0)
  })

  it('確定刪除：送出 DELETE 並回到首頁', async () => {
    const { wrapper, fetchMock, router } = await openSettled()

    await button(wrapper, '刪除後端').trigger('click')
    await wrapper.findAll('dialog button').find((b) => b.text() === '刪除')!.trigger('click')

    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('home'))
    expect(writes(fetchMock)[0]).toMatchObject({ url: '/api/backends/github', method: 'DELETE' })
  })
})

describe('BackendView 工具區塊', () => {
  const toolRows = (w: VueWrapper) => w.findAll('.tool-list li')
  const manyTools = (n: number) => ({
    ...TOOL_LIST,
    tools: Array.from({ length: n }, (_, i) => ({ name: `tool_${i}`, description: i === 0 ? 'Special one.' : `Does thing ${i}.` })),
  })

  it('列出帶前綴的工具名稱與說明；沒有說明時用 title，兩者都沒有就只有名稱', async () => {
    const { wrapper, fetchMock } = await openSettled()

    expect(toolRequests(fetchMock)).toEqual(['/api/backends/github/tools'])
    expect(wrapper.find('#tools-title').text()).toContain('3')
    const rows = toolRows(wrapper)
    expect(rows.map((r) => r.find('code').text())).toEqual(['github__create_issue', 'github__list_issues', 'github__get_user'])
    expect(rows[0]!.find('.tool-prefix').text()).toBe('github__')
    expect(rows[0]!.text()).toContain('Create a new issue.')
    expect(rows[1]!.text()).toContain('List issues.')
    expect(rows[2]!.find('.tool-desc').exists()).toBe(false)
    expect(wrapper.text()).toContain(`清單取得於 ${timeText(TOOL_LIST.fetched_at)}`)
  })

  it('title 只在沒有 description 時當說明', async () => {
    const tools = { ...TOOL_LIST, tools: [{ name: 'a', title: 'Only title' }] }
    const { wrapper } = await openSettled({ tools: () => json(tools) })
    expect(toolRows(wrapper)[0]!.text()).toContain('Only title')
  })

  it('載入中：三列骨架，載入完成後換成清單', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    backendApi({ tools: async () => (await gate, json(TOOL_LIST)) })
    const { wrapper } = await openPage('/backends/github')

    await vi.waitFor(() => expect(wrapper.find('.tool-list').exists()).toBe(true))
    expect(wrapper.find('.tool-list').attributes('aria-busy')).toBe('true')
    expect(toolRows(wrapper)).toHaveLength(3)
    expect(toolRows(wrapper)[0]!.find('code').exists()).toBe(false)

    release()
    await vi.waitFor(() => expect(wrapper.find('.tool-list').attributes('aria-busy')).toBe('false'))
    expect(toolRows(wrapper)[0]!.find('code').text()).toBe('github__create_issue')
  })

  it('後端沒有工具：說明目前沒有提供', async () => {
    const { wrapper } = await openSettled({ tools: () => json({ tools: [], fetched_at: 1_796_644_800, stale: false }) })
    expect(wrapper.find('.tool-list').text()).toContain('這個後端目前沒有提供工具。')
    expect(wrapper.find('input[type="search"]').exists()).toBe(false)
  })

  it('從沒取得過清單：提示後端連線正常後重新整理，不顯示取得時間', async () => {
    const { wrapper } = await openSettled({ tools: () => json({ tools: [], fetched_at: null, stale: false }) })
    expect(wrapper.find('.tool-list').text()).toContain('還沒有取得工具清單。後端連線正常後，重新整理此頁即可看到。')
    expect(wrapper.text()).not.toContain('清單取得於')
  })

  it('這次重抓失敗、回的是舊快取：清單下方用警示色說明是何時取得的', async () => {
    const { wrapper } = await openSettled({ tools: () => json({ ...TOOL_LIST, stale: true }) })
    const at = timeText(TOOL_LIST.fetched_at)

    expect(toolRows(wrapper)).toHaveLength(3)
    const warn = wrapper.find('.warn')
    expect(warn.text()).toBe(`無法連到後端，顯示的是 ${at} 取得的清單。`)
    expect(wrapper.text()).not.toContain('清單取得於')
  })

  it('已停用：仍列出快取的工具，並說明客戶端看不到', async () => {
    const { wrapper } = await openSettled({
      backends: () => json({ backends: [{ ...BACKEND, enabled: false }] }),
      statuses: () => json({ backends: [{ ...STATUS_ONLINE, state: 'disabled', enabled: false }] }),
    })

    expect(wrapper.text()).toContain('已停用，客戶端看不到這些工具。')
    expect(toolRows(wrapper)).toHaveLength(3)
  })

  it('啟用中不顯示停用說明', async () => {
    const { wrapper } = await openSettled()
    expect(wrapper.text()).not.toContain('客戶端看不到這些工具')
  })

  it('讀取失敗：顯示錯誤，其他區塊照常', async () => {
    const { wrapper } = await openSettled({ tools: () => json({}, 500) })

    expect(wrapper.find('.tool-list [role="alert"]').text()).toContain('無法讀取工具清單（500）')
    expect(wrapper.find('form').exists()).toBe(true)
    expect(wrapper.find('[role="status"]').text()).toBe('已連線')
  })

  it('12 個以內不出現篩選框；13 個以上出現，依名稱與說明過濾', async () => {
    const few = await openSettled({ tools: () => json(manyTools(12)) })
    expect(few.wrapper.find('input[type="search"]').exists()).toBe(false)
    few.wrapper.unmount()

    const { wrapper } = await openSettled({ tools: () => json(manyTools(13)) })
    const input = wrapper.find('input[type="search"]')
    expect(input.exists()).toBe(true)
    expect(toolRows(wrapper)).toHaveLength(13)

    await input.setValue('tool_12')
    expect(toolRows(wrapper).map((r) => r.find('code').text())).toEqual(['github__tool_12'])

    await input.setValue('SPECIAL')
    expect(toolRows(wrapper).map((r) => r.find('code').text())).toEqual(['github__tool_0'])

    await input.setValue('不存在')
    expect(wrapper.find('.tool-list').text()).toContain('沒有符合的工具。')

    await input.setValue('')
    expect(toolRows(wrapper)).toHaveLength(13)
  })

  it('找不到這個後端：不去要工具清單', async () => {
    const { fetchMock } = await openSettled({}, 'nope')
    expect(toolRequests(fetchMock)).toEqual([])
  })

  it('編輯網址後重抓工具清單；只停用則不重抓', async () => {
    const { wrapper, fetchMock, router } = await openSettled()
    const toolCalls = () => toolRequests(fetchMock).length
    expect(toolCalls()).toBe(1)

    await button(wrapper, '停用後端').trigger('click')
    await vi.waitFor(() => expect(writes(fetchMock)).toHaveLength(1))
    await vi.waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => String(url) === '/api/backends')).toHaveLength(2))
    expect(toolCalls()).toBe(1)

    await wrapper.find('input[name="url"]').setValue('https://b.example/mcp/github')
    await wrapper.find('form').trigger('submit')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('home'))
    expect(toolCalls()).toBe(2)
  })

  it('刪除後端：不會再去要這個後端的工具清單（它已經不存在）', async () => {
    const { wrapper, fetchMock, router } = await openSettled()

    await button(wrapper, '刪除後端').trigger('click')
    await wrapper.findAll('dialog button').find((b) => b.text() === '刪除')!.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('home'))

    expect(toolRequests(fetchMock)).toHaveLength(1)
  })
})
