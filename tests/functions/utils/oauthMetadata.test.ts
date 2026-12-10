import { describe, expect, it } from 'vitest'

import {
  authorizationServerMetadata,
  metadataUrl,
  protectedResourceMetadata,
  resourceOk,
  resourceUrl,
} from '@functions/utils/oauthMetadata'

const ISSUER = 'https://gateway.test'

describe('resourceUrl / metadataUrl', () => {
  it('受保護資源是 issuer 加上 /mcp', () => {
    expect(resourceUrl(ISSUER)).toBe('https://gateway.test/mcp')
  })

  it('401 要指向的 metadata 網址', () => {
    expect(metadataUrl(ISSUER)).toBe('https://gateway.test/.well-known/oauth-protected-resource/mcp')
  })
})

describe('resourceOk（RFC 8707 resource）', () => {
  it.each([ISSUER, `${ISSUER}/`, `${ISSUER}/mcp`, `${ISSUER}/mcp/`])('%s 通過', (r) => {
    expect(resourceOk(r, ISSUER)).toBe(true)
  })

  it.each(['https://other.test', `${ISSUER}/mcp/extra`, `${ISSUER}/other`, 'https://gateway.test.evil.com/mcp', ''])(
    '%s 不通過',
    (r) => {
      expect(resourceOk(r, ISSUER)).toBe(false)
    },
  )
})

describe('protectedResourceMetadata', () => {
  it('指出資源網址、授權伺服器與只用 header 帶 token', () => {
    expect(protectedResourceMetadata(ISSUER)).toEqual({
      resource: 'https://gateway.test/mcp',
      authorization_servers: [ISSUER],
      bearer_methods_supported: ['header'],
    })
  })
})

describe('authorizationServerMetadata', () => {
  const meta = authorizationServerMetadata(ISSUER)

  it('三個端點都掛在 issuer 底下', () => {
    expect(meta.issuer).toBe(ISSUER)
    expect(meta.authorization_endpoint).toBe(`${ISSUER}/authorize`)
    expect(meta.token_endpoint).toBe(`${ISSUER}/token`)
    expect(meta.registration_endpoint).toBe(`${ISSUER}/register`)
  })

  it('宣告支援授權回應的 iss 參數（RFC 9207）', () => {
    expect(meta.authorization_response_iss_parameter_supported).toBe(true)
  })

  it('只支援 code、S256 與 public client（沒有 secret）', () => {
    expect(meta.response_types_supported).toEqual(['code'])
    expect(meta.code_challenge_methods_supported).toEqual(['S256'])
    expect(meta.token_endpoint_auth_methods_supported).toEqual(['none'])
    expect(meta.grant_types_supported).toEqual(['authorization_code', 'refresh_token'])
  })
})
