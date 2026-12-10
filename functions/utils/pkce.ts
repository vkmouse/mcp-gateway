import { base64UrlEncode, safeEqual, sha256Bytes } from './crypto'

/** code_challenge：S256 的輸出是 43 字元的 base64url（無 padding）。 */
export const validChallenge = (c: string): boolean => /^[A-Za-z0-9_-]{43}$/.test(c)

/** code_verifier：RFC 7636 規定 43~128 字元，字元集 [A-Za-z0-9-._~]。 */
export const validVerifier = (v: string): boolean => /^[A-Za-z0-9\-._~]{43,128}$/.test(v)

export async function pkceOk(verifier: string, challenge: string): Promise<boolean> {
  const expect = base64UrlEncode(await sha256Bytes(verifier))
  return safeEqual(expect, challenge)
}
