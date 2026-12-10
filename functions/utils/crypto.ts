const enc = new TextEncoder()

export async function sha256Bytes(s: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))
}

export function toHex(b: Uint8Array): string {
  let out = ''
  for (const x of b) out += x.toString(16).padStart(2, '0')
  return out
}

/** token 的索引鍵 = SHA-256 hex。 */
export async function sha256Hex(s: string): Promise<string> {
  return toHex(await sha256Bytes(s))
}

export function base64UrlEncode(b: Uint8Array): string {
  let bin = ''
  for (const x of b) bin += String.fromCharCode(x)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** 256 bit 的 URL-safe 隨機字串。 */
export function randomToken(): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)))
}

/** 常數時間比較：先各自雜湊成固定長度，避免長度與內容外洩。 */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([sha256Bytes(a), sha256Bytes(b)])
  let diff = 0
  for (let i = 0; i < ha.length; i++) diff |= (ha[i] ?? 0) ^ (hb[i] ?? 0)
  return diff === 0
}

export function base64UrlDecode(s: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)
  try {
    return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

const IV_BYTES = 12
const SEALED_PREFIX = 'v1'

/** 金鑰字串 → AES-GCM 256 金鑰（取字串的 SHA-256 當金鑰材料，所以任何夠長的字串都能用）。 */
async function aesKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', await sha256Bytes(secret), 'AES-GCM', false, ['encrypt', 'decrypt'])
}

/** AES-GCM 加密。輸出 `v1.<iv>.<密文>`（base64url），每次的 IV 都是新的隨機值。 */
export async function encryptSecret(plain: string, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), enc.encode(plain)))
  return `${SEALED_PREFIX}.${base64UrlEncode(iv)}.${base64UrlEncode(sealed)}`
}

/** 解密 encryptSecret 的輸出；格式不對、金鑰錯誤或被竄改都回 null。 */
export async function decryptSecret(stored: string, secret: string): Promise<string | null> {
  const [prefix, ivText, dataText, ...rest] = stored.split('.')
  if (prefix !== SEALED_PREFIX || ivText === undefined || dataText === undefined || rest.length > 0) return null
  const iv = base64UrlDecode(ivText)
  const data = base64UrlDecode(dataText)
  if (!iv || !data || iv.length !== IV_BYTES) return null
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await aesKey(secret), data)
    return new TextDecoder().decode(plain)
  } catch {
    return null
  }
}
