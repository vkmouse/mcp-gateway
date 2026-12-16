import { describe, expect, it } from 'vitest'

import { isLoopbackRedirect, redirectAllowed } from '@functions/utils/redirects'

describe('redirectAllowed', () => {
  it.each([
    'https://agent.meta.ai/api/hatch/oauth/callback',
    'https://chatgpt.com/connector_platform_oauth_redirect',
    'https://claude.ai/api/mcp/auth_callback',
    'https://claude.com/api/mcp/auth_callback',
  ])('白名單網址 %s 完全比對通過', (uri) => {
    expect(redirectAllowed(uri)).toBe(true)
  })

  it('白名單是完全比對：多一個斜線、多一段路徑都不行', () => {
    expect(redirectAllowed('https://claude.ai/api/mcp/auth_callback/')).toBe(false)
    expect(redirectAllowed('https://claude.ai/api/mcp/auth_callback?x=1')).toBe(false)
    expect(redirectAllowed('https://claude.ai/other')).toBe(false)
  })

  it('不在白名單的網站不行', () => {
    expect(redirectAllowed('https://evil.example/cb')).toBe(false)
  })

  it.each(['http://localhost:3000/cb', 'http://127.0.0.1/cb', 'http://[::1]:8080/cb'])(
    'loopback %s 通過',
    (uri) => {
      expect(redirectAllowed(uri)).toBe(true)
    },
  )

  it('空字串、含 #、含空白或控制字元、超過 512 字元都拒絕', () => {
    expect(redirectAllowed('')).toBe(false)
    expect(redirectAllowed('http://localhost/cb#frag')).toBe(false)
    expect(redirectAllowed('http://localhost/c b')).toBe(false)
    expect(redirectAllowed('http://localhost/cb\n')).toBe(false)
    expect(redirectAllowed('http://localhost/' + 'a'.repeat(512))).toBe(false)
  })
})

describe('isLoopbackRedirect', () => {
  it('只接受 http（https 的 localhost 不算）', () => {
    expect(isLoopbackRedirect('https://localhost/cb')).toBe(false)
  })

  it('主機必須剛好是 localhost / 127.0.0.1 / ::1', () => {
    expect(isLoopbackRedirect('http://localhost.evil.com/cb')).toBe(false)
    expect(isLoopbackRedirect('http://127.0.0.1.evil.com/cb')).toBe(false)
    expect(isLoopbackRedirect('http://evil.com/cb')).toBe(false)
  })

  it('含 userinfo（@）的網址一律不算，避免不同解析器對主機的判讀不一致', () => {
    expect(isLoopbackRedirect('http://user@localhost/cb')).toBe(false)
    expect(isLoopbackRedirect('http://localhost@evil.com/cb')).toBe(false)
  })

  it('埠號可有可無，但必須是 1 到 5 位數字', () => {
    expect(isLoopbackRedirect('http://localhost')).toBe(true)
    expect(isLoopbackRedirect('http://localhost:80')).toBe(true)
    expect(isLoopbackRedirect('http://localhost:65535/cb')).toBe(true)
    expect(isLoopbackRedirect('http://localhost:123456/cb')).toBe(false)
    expect(isLoopbackRedirect('http://localhost:/cb')).toBe(false)
    expect(isLoopbackRedirect('http://localhost:abc/cb')).toBe(false)
  })

  it('IPv6 的方括號要成對，後面只能接埠號', () => {
    expect(isLoopbackRedirect('http://[::1]/cb')).toBe(true)
    expect(isLoopbackRedirect('http://[::1/cb')).toBe(false)
    expect(isLoopbackRedirect('http://[::1]x/cb')).toBe(false)
  })

  it('路徑與 query 不影響判斷', () => {
    expect(isLoopbackRedirect('http://localhost?x=1')).toBe(true)
    expect(isLoopbackRedirect('http://127.0.0.1:9/a/b?c=d')).toBe(true)
  })
})
