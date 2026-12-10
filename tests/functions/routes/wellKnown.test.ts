import { describe, expect, it } from 'vitest'

import { onRequest as authorizationServer } from '@functions/.well-known/oauth-authorization-server'
import { onRequest as protectedResource } from '@functions/.well-known/oauth-protected-resource/index'
import { onRequest as protectedResourceMcp } from '@functions/.well-known/oauth-protected-resource/mcp'
import { authorizationServerMetadata, protectedResourceMetadata } from '@functions/utils/oauthMetadata'
import { callRoute, ISSUER, makeEnv, url } from '@tests/helpers/context'

const env = makeEnv({} as D1Database)
const get = (handler: PagesFunction<any>, path: string, e = env, method = 'GET') =>
  callRoute(handler, new Request(url(path), { method }), e)

describe('/.well-known/oauth-authorization-server', () => {
  it('回授權伺服器的 metadata，且開放跨站讀取', async () => {
    const res = await get(authorizationServer, '/.well-known/oauth-authorization-server')

    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(await res.json()).toEqual(authorizationServerMetadata(ISSUER))
  })

  it('issuer 以 PUBLIC_URL 為準', async () => {
    const res = await get(
      authorizationServer,
      '/.well-known/oauth-authorization-server',
      makeEnv({} as D1Database, { PUBLIC_URL: 'https://gw.example.com' }),
    )
    expect(await res.json()).toMatchObject({ issuer: 'https://gw.example.com', token_endpoint: 'https://gw.example.com/token' })
  })

  it('PUBLIC_URL 設定錯誤 → 500', async () => {
    const res = await get(
      authorizationServer,
      '/.well-known/oauth-authorization-server',
      makeEnv({} as D1Database, { PUBLIC_URL: 'http://gw.example.com' }),
    )
    expect(res.status).toBe(500)
  })

  it('POST 回 405，Allow: GET', async () => {
    const res = await get(authorizationServer, '/.well-known/oauth-authorization-server', env, 'POST')
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('GET')
  })
})

describe.each([
  ['/.well-known/oauth-protected-resource', protectedResource],
  ['/.well-known/oauth-protected-resource/mcp', protectedResourceMcp],
])('%s', (path, handler) => {
  it('回受保護資源的 metadata，且開放跨站讀取', async () => {
    const res = await get(handler, path)

    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(await res.json()).toEqual(protectedResourceMetadata(ISSUER))
  })

  it('POST 回 405', async () => {
    expect((await get(handler, path, env, 'POST')).status).toBe(405)
  })
})
