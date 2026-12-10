import { afterEach, describe, expect, it, vi } from 'vitest'
import { VueQueryPlugin } from '@tanstack/vue-query'
import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

import App from '@/App.vue'
import HomeView from '@/views/HomeView.vue'
import { BACKEND, json, makeQueryClient, STATUS_ONLINE, stubFetch } from '../helpers'

describe('App', () => {
  afterEach(() => localStorage.clear())

  it('固定顯示標題，登入後渲染目前路由的頁面', async () => {
    localStorage.setItem('CF_ACCESS_CLIENT_ID', 'id')
    localStorage.setItem('CF_ACCESS_CLIENT_SECRET', 'secret')
    stubFetch((url) => json({ backends: [url === '/api/backends/status' ? STATUS_ONLINE : BACKEND] }))
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: HomeView }] })
    await router.push('/')
    await router.isReady()

    const wrapper = mount(App, { global: { plugins: [router, [VueQueryPlugin, { queryClient: makeQueryClient() }]] } })

    await vi.waitFor(() => expect(wrapper.find('main').text()).toContain('一個網址，連到所有工具'))
    expect(wrapper.find('header').text()).toBe('mcp-gateway')
    expect(wrapper.find('main').text()).toContain('一個網址，連到所有工具')
  })
})
