import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

import AccessGate from '@/components/AccessGate.vue'
import { json, stubFetch } from '../helpers'

const open = async () => {
  const wrapper = mount(AccessGate, { slots: { default: '<p id="secret-page">內容</p>' } })
  await flushPromises()
  return wrapper
}

const fill = async (wrapper: Awaited<ReturnType<typeof open>>) => {
  const [id, secret] = wrapper.findAll('input')
  await id!.setValue(' the-id ')
  await secret!.setValue('the-secret')
  await wrapper.find('form').trigger('submit')
}

describe('AccessGate', () => {
  afterEach(() => localStorage.clear())

  it('沒存過憑證：顯示登入表單，不渲染內容、不發請求', async () => {
    const fetchMock = stubFetch(() => json({}))
    const wrapper = await open()

    expect(wrapper.find('form').exists()).toBe(true)
    expect(wrapper.find('#secret-page').exists()).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('登入成功：帶 Access header、存下憑證、顯示內容', async () => {
    const fetchMock = stubFetch(() => json({ status: 'ok' }))
    const wrapper = await open()
    await fill(wrapper)

    await vi.waitFor(() => expect(wrapper.find('#secret-page').exists()).toBe(true))
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/login', {
      method: 'GET',
      headers: { 'CF-Access-Client-Id': 'the-id', 'CF-Access-Client-Secret': 'the-secret' },
    })
    expect(localStorage.getItem('CF_ACCESS_CLIENT_ID')).toBe('the-id')
  })

  it.each([401, 403, 500])('登入失敗（%s）：顯示錯誤、不存憑證', async (status) => {
    stubFetch(() => json({}, status))
    const wrapper = await open()
    await fill(wrapper)

    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
    expect(wrapper.find('#secret-page').exists()).toBe(false)
    expect(localStorage.getItem('CF_ACCESS_CLIENT_SECRET')).toBeNull()
  })

  it('存過的憑證仍有效：直接顯示內容', async () => {
    localStorage.setItem('CF_ACCESS_CLIENT_ID', 'id')
    localStorage.setItem('CF_ACCESS_CLIENT_SECRET', 'secret')
    stubFetch(() => json({ status: 'ok' }))
    const wrapper = await open()

    await vi.waitFor(() => expect(wrapper.find('#secret-page').exists()).toBe(true))
    expect(wrapper.find('form').exists()).toBe(false)
  })
})
