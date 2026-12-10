import { describe, expect, it } from 'vitest'

import {
  base64UrlDecode,
  base64UrlEncode,
  decryptSecret,
  encryptSecret,
  randomToken,
  safeEqual,
  sha256Hex,
  toHex,
} from '@functions/utils/crypto'

describe('sha256Hex', () => {
  it('算出已知的 SHA-256（"abc" 的標準答案）', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('輸出固定是 64 個小寫十六進位字元', async () => {
    expect(await sha256Hex('')).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('toHex', () => {
  it('每個位元組補成兩位', () => {
    expect(toHex(new Uint8Array([0, 15, 255]))).toBe('000fff')
  })
})

describe('base64UrlEncode', () => {
  it('把 + 與 / 換成 - 與 _', () => {
    // 標準 base64 是 "+//+"
    expect(base64UrlEncode(new Uint8Array([251, 255, 254]))).toBe('-__-')
  })

  it('不帶結尾的 = 補位', () => {
    expect(base64UrlEncode(new Uint8Array([1]))).toBe('AQ')
  })
})

describe('randomToken', () => {
  it('是 43 個 URL-safe 字元（256 bit 的 base64url）', () => {
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it('每次都不一樣', () => {
    expect(randomToken()).not.toBe(randomToken())
  })
})

describe('safeEqual', () => {
  it('相同字串為 true', async () => {
    expect(await safeEqual('secret', 'secret')).toBe(true)
  })

  it('內容不同為 false', async () => {
    expect(await safeEqual('secret', 'Secret')).toBe(false)
  })

  it('長度不同為 false', async () => {
    expect(await safeEqual('secret', 'secret1')).toBe(false)
  })

  it('兩個空字串視為相同', async () => {
    expect(await safeEqual('', '')).toBe(true)
  })
})

describe('base64UrlDecode', () => {
  it('是 base64UrlEncode 的反運算（含需要補 = 與 - _ 的內容）', () => {
    for (const bytes of [[], [0], [251, 255], [1, 2, 3, 4, 5], [250, 251, 252, 253]]) {
      const u8 = new Uint8Array(bytes)
      expect(base64UrlDecode(base64UrlEncode(u8))).toEqual(u8)
    }
  })

  it('字元不合法（標準 base64 的 + / =）或長度不可能的回 null', () => {
    expect(base64UrlDecode('a+b')).toBeNull()
    expect(base64UrlDecode('a/b')).toBeNull()
    expect(base64UrlDecode('ab==')).toBeNull()
    expect(base64UrlDecode('abcde')).toBeNull()
  })
})

describe('encryptSecret / decryptSecret', () => {
  const KEY = 'a-key-that-is-long-enough-0123456789'

  it('加密後可以用同一把金鑰解回原文（含中文與長字串）', async () => {
    for (const plain of ['token', '密碼-🔑', 'x'.repeat(500)]) {
      expect(await decryptSecret(await encryptSecret(plain, KEY), KEY)).toBe(plain)
    }
  })

  it('輸出格式 v1.<iv>.<密文>，而且不含明文', async () => {
    const sealed = await encryptSecret('super-secret-token', KEY)
    expect(sealed).toMatch(/^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+$/)
    expect(sealed).not.toContain('super-secret-token')
  })

  it('每次的 IV 都是新的：同樣的明文每次加密結果不同', async () => {
    expect(await encryptSecret('same', KEY)).not.toBe(await encryptSecret('same', KEY))
  })

  it('金鑰不對回 null', async () => {
    expect(await decryptSecret(await encryptSecret('token', KEY), 'another-key-0123456789-0123456789-xyz')).toBeNull()
  })

  it('密文被竄改回 null（GCM 的驗證標籤）', async () => {
    const [v, iv, data] = (await encryptSecret('token', KEY)).split('.')
    const flipped = (data!.startsWith('A') ? 'B' : 'A') + data!.slice(1)
    expect(await decryptSecret([v, iv, flipped].join('.'), KEY)).toBeNull()
  })

  it.each(['', 'plain-text', 'v1.only-two', 'v2.aaaaaaaaaaaaaaaa.bbbb', 'v1.a.b.c', 'v1.***.bbbb', 'v1.AAAA.bbbb'])(
    '格式不對（%j）回 null，不丟例外',
    async (stored) => {
      expect(await decryptSecret(stored, KEY)).toBeNull()
    },
  )
})
