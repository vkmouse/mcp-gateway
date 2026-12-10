import { describe, expect, it, vi } from 'vitest'

import { ConfigError, OAuthError } from '@functions/utils/errors'
import { oauthHandler, route } from '@functions/utils/route'
import { makeContext, makeEnv, url } from '@tests/helpers/context'

const env = makeEnv({} as D1Database)
const ctx = (method: string) => makeContext(new Request(url('/x'), { method }), env)

describe('route', () => {
  it('依 HTTP method 呼叫對應的 handler', async () => {
    const get = vi.fn(() => new Response('get'))
    const post = vi.fn(() => new Response('post'))
    const handle = route({ GET: get, POST: post })

    expect(await (await handle(ctx('POST'))).text()).toBe('post')
    expect(post).toHaveBeenCalledTimes(1)
    expect(get).not.toHaveBeenCalled()
  })

  it.each(['PUT', 'DELETE'])('%s 也能分派（管理 API 用）', async (method) => {
    const handle = route({ [method]: () => new Response(method) } as Parameters<typeof route>[0])
    expect(await (await handle(ctx(method))).text()).toBe(method)
  })

  it('支援非同步的 handler', async () => {
    const handle = route({ GET: async () => new Response('later') })
    expect(await (await handle(ctx('GET'))).text()).toBe('later')
  })

  it('不支援的 method 回 405 JSON，Allow 列出所有支援的 method', async () => {
    const res = await route({ GET: () => new Response(), POST: () => new Response() })(ctx('DELETE'))
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('GET, POST')
    expect(await res.json()).toEqual({ error: 'method_not_allowed' })
  })

  it('handler 丟 ConfigError → 500 server_misconfigured，細節只進 log', async () => {
    const res = await route({
      GET: () => {
        throw new ConfigError('BACKEND_TOKEN_KEY 太短')
      },
    })(ctx('GET'))

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'server_misconfigured' })
    expect(console.error).toHaveBeenCalledWith('[config] BACKEND_TOKEN_KEY 太短')
  })

  it('handler 丟其他例外 → 500 server_error，不把例外訊息回給 client', async () => {
    const boom = new Error('資料庫密碼是 hunter2')
    const res = await route({
      GET: async () => {
        throw boom
      },
    })(ctx('GET'))

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'server_error' })
    expect(console.error).toHaveBeenCalledWith('[error]', boom)
  })
})

describe('oauthHandler', () => {
  it('沒有例外時原樣回傳 handler 的 Response', async () => {
    const res = await oauthHandler(() => new Response('ok', { status: 201 }))(ctx('POST'))
    expect(res.status).toBe(201)
  })

  it('OAuthError 轉成 RFC 6749 的錯誤回應，狀態碼取自錯誤本身', async () => {
    const res = await oauthHandler(() => {
      throw new OAuthError('temporarily_unavailable', 'full', 503)
    })(ctx('POST'))

    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'temporarily_unavailable', error_description: 'full' })
  })

  it('OAuthError 預設狀態碼是 400', async () => {
    const res = await oauthHandler(() => {
      throw new OAuthError('invalid_request', 'bad')
    })(ctx('POST'))
    expect(res.status).toBe(400)
  })

  it('其他例外不處理，繼續往外丟給 route()', async () => {
    const handler = oauthHandler(() => {
      throw new Error('boom')
    })
    await expect(handler(ctx('POST'))).rejects.toThrow('boom')
  })
})
