import { describe, expect, it } from 'vitest'

import { pkceOk, validChallenge, validVerifier } from '@functions/utils/pkce'
import { makePkce } from '@tests/helpers/oauth'

describe('validChallenge', () => {
  it('只接受 43 個 base64url 字元', () => {
    expect(validChallenge('A'.repeat(43))).toBe(true)
    expect(validChallenge('A'.repeat(42))).toBe(false)
    expect(validChallenge('A'.repeat(44))).toBe(false)
  })

  it('拒絕 base64url 以外的字元', () => {
    expect(validChallenge('A'.repeat(42) + '+')).toBe(false)
    expect(validChallenge('A'.repeat(42) + '=')).toBe(false)
  })
})

describe('validVerifier', () => {
  it('長度要在 43 到 128 之間（RFC 7636）', () => {
    expect(validVerifier('a'.repeat(42))).toBe(false)
    expect(validVerifier('a'.repeat(43))).toBe(true)
    expect(validVerifier('a'.repeat(128))).toBe(true)
    expect(validVerifier('a'.repeat(129))).toBe(false)
  })

  it('允許 - . _ ~，拒絕空白與其他符號', () => {
    expect(validVerifier('-._~'.repeat(11))).toBe(true)
    expect(validVerifier('a'.repeat(42) + ' ')).toBe(false)
    expect(validVerifier('a'.repeat(42) + '+')).toBe(false)
  })
})

describe('pkceOk', () => {
  it('RFC 7636 附錄 B 的範例通過', async () => {
    expect(
      await pkceOk('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk', 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'),
    ).toBe(true)
  })

  it('verifier 與 challenge 對得上就通過', async () => {
    const { verifier, challenge } = makePkce()
    expect(await pkceOk(verifier, challenge)).toBe(true)
  })

  it('verifier 不對就失敗', async () => {
    const { challenge } = makePkce()
    expect(await pkceOk(makePkce().verifier, challenge)).toBe(false)
  })
})
