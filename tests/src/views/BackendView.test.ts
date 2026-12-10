import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, type VueWrapper } from '@vue/test-utils'

import { BACKEND, backendApi, json, openPage, sentJson, STATUS_ONLINE } from '../helpers'

enableAutoUnmount(afterEach)

const button = (w: VueWrapper, text: string) => w.findAll('button').find((b) => b.text() === text)!
const writes = (fetchMock: ReturnType<typeof backendApi>) =>
  fetchMock.mock.calls.flatMap(([url, init], i) => (init?.method ? [{ url, method: init.method, i }] : []))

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
    expect(wrapper.text()).toContain('github__')
    expect(wrapper.find('[role="status"]').text()).toBe('已連線')
    expect(wrapper.find('.detail').text()).toBe('回應 42 ms，3 個工具。')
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
    await button(wrapper, '停用').trigger('click')

    await vi.waitFor(() => expect(writes(fetchMock)).toHaveLength(1))
    expect(sentJson(fetchMock, writes(fetchMock)[0]!.i)).toEqual({ enabled: false })
    expect(router.currentRoute.value.name).toBe('backend')
  })

  it('停用失敗：在狀況卡上顯示原因', async () => {
    const { wrapper } = await openSettled({ write: () => json({ message: '後端不存在。' }, 404) })
    await button(wrapper, '停用').trigger('click')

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
