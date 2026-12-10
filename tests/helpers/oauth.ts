import { createHash, randomBytes } from 'node:crypto'

/** 本機 loopback 的 redirect_uri，任何 client 都能註冊。 */
export const REDIRECT_URI = 'http://127.0.0.1:9999/cb'

/** PKCE 的 verifier 與 S256 challenge；刻意用 node:crypto 自己算，不借用被測試的程式碼。 */
export function makePkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}
