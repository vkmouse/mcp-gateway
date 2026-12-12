import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { routes } from '@/router'
import { vi } from 'vitest'

/** 測試用的 QueryClient：重試不等待、不保留快取，避免測試之間互相影響。 */
export function makeQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retryDelay: 0, gcTime: 0 } } })
}

/** 取代全域 fetch；handler 依網址與選項回傳 Response，或丟出例外模擬斷線。 */
export function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => handler(String(input), init))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** 取出某次 fetch 呼叫送出的 JSON body。 */
export function sentJson(fetchMock: ReturnType<typeof stubFetch>, call: number): unknown {
  const init = fetchMock.mock.calls[call]?.[1]
  return JSON.parse(String(init?.body))
}

export const PENDING = { client_name: 'Claude', redirect_uri: 'https://claude.ai/api/mcp/auth_callback' }

/** 後端的核准頁 API：pending 與 decision 各自指定回應。 */
export function approveApi(opts: { pending?: () => Response; decision?: () => Response | Promise<Response> } = {}) {
  return stubFetch((url) => {
    if (url.startsWith('/api/authorize/pending')) return (opts.pending ?? (() => json(PENDING)))()
    if (url === '/api/authorize/decision') return (opts.decision ?? (() => json({ status: 'redirect', redirect: 'https://c.test/cb?code=1' })))()
    throw new Error(`未預期的請求：${url}`)
  })
}

export const BACKEND = { name: 'github', url: 'https://adapter.example.com/mcp/github', enabled: true, created_at: 1, updated_at: 1 }

export const STATUS_ONLINE = {
  name: 'github',
  state: 'online',
  enabled: true,
  latency_ms: 42,
  tool_count: 3,
  host: 'adapter.example.com',
  checked_at: 1_796_644_800,
}

export const TOOL_LIST = {
  tools: [
    { name: 'create_issue', title: 'Create issue', description: 'Create a new issue.' },
    { name: 'list_issues', description: 'List issues.' },
    { name: 'get_user' },
  ],
  fetched_at: 1_796_644_800,
  stale: false,
}

export const CLIENT = {
  client_id: 'client-1',
  client_name: 'Claude',
  redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
  last_issued_at: 1_796_644_800,
}

/** 後端管理 API：清單與狀況各自指定回應；寫入類請求交給 write。 */
export function backendApi(
  opts: {
    backends?: () => Response
    statuses?: () => Response | Promise<Response>
    clients?: () => Response
    tools?: () => Response | Promise<Response>
    write?: () => Response
  } = {},
) {
  return stubFetch((url, init) => {
    if (init?.method) return (opts.write ?? (() => json({})))()
    if (url === '/api/backends') return (opts.backends ?? (() => json({ backends: [BACKEND] })))()
    if (url === '/api/backends/status') return (opts.statuses ?? (() => json({ backends: [STATUS_ONLINE] })))()
    if (url.endsWith('/tools')) return (opts.tools ?? (() => json(TOOL_LIST)))()
    if (url === '/api/clients') return (opts.clients ?? (() => json({ clients: [CLIENT] })))()
    throw new Error(`未預期的請求：${url}`)
  })
}

/** 在一個真的元件裡執行 composable（它需要 Vue 的 setup 環境與 QueryClient），回傳它的結果。 */
export function withSetup<T>(composable: () => T): T {
  let result!: T
  mount(
    defineComponent({
      setup() {
        result = composable()
        return () => null
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient: makeQueryClient() }]] } },
  )
  return result
}

/**
 * 用正式的路由表（記憶體 history）開啟某個網址，畫面上放一個 RouterView，
 * 所以點連結、儲存後導頁都會真的換頁，可以檢查 router.currentRoute。
 */
export async function openPage(path: string) {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(defineComponent({ setup: () => () => h(RouterView) }), {
    global: { plugins: [router, [VueQueryPlugin, { queryClient: makeQueryClient() }]] },
    attachTo: document.body,
  })
  await flushPromises()
  return { wrapper, router }
}
