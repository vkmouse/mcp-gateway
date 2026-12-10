import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount } from '@vue/test-utils'

import { backendApi, json, openPage, sentJson } from '../helpers'

enableAutoUnmount(afterEach)

const writes = (fetchMock: ReturnType<typeof backendApi>) =>
  fetchMock.mock.calls.flatMap(([url, init], i) => (init?.method ? [{ url, method: init.method, i }] : []))

describe('AddBackendView', () => {
  it('只做寫入：開啟新增頁不會去查清單或探測後端', async () => {
    const fetchMock = backendApi()
    await openPage('/add')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('送出欄位，成功後回到首頁', async () => {
    const fetchMock = backendApi()
    const { wrapper, router } = await openPage('/add')

    await wrapper.find('input[name="name"]').setValue('docs')
    await wrapper.find('input[name="url"]').setValue('https://a.example/mcp/docs')
    await wrapper.find('input[name="token"]').setValue('secret')
    await wrapper.find('form').trigger('submit')

    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('home'))
    const [sent] = writes(fetchMock)
    expect(sent).toMatchObject({ url: '/api/backends', method: 'POST' })
    expect(sentJson(fetchMock, sent!.i)).toEqual({ name: 'docs', url: 'https://a.example/mcp/docs', token: 'secret' })
  })

  it('儲存失敗：留在新增頁，表單底部顯示伺服器的說明', async () => {
    backendApi({ write: () => json({ message: '已經有同名的後端。' }, 409) })
    const { wrapper, router } = await openPage('/add')

    await wrapper.find('form').trigger('submit')

    await vi.waitFor(() => expect(wrapper.find('form [role="alert"]').text()).toBe('已經有同名的後端。'))
    expect(router.currentRoute.value.name).toBe('backend-new')
  })

  it('取消：回到首頁，不送出任何請求', async () => {
    const fetchMock = backendApi()
    const { wrapper, router } = await openPage('/add')

    await wrapper.findAll('button').find((b) => b.text() === '取消')!.trigger('click')

    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('home'))
    expect(writes(fetchMock)).toHaveLength(0)
  })
})
