import { ALLOWED_REDIRECTS, LOOPBACK_HOSTNAMES } from './constants'

const ALLOWED_ORIGINS = new Set(ALLOWED_REDIRECTS.map((u) => new URL(u).origin))

/** 規格要求驗證 Origin：本服務自己、已知的 connector 平台、本機 loopback 才放行。 */
export function originAllowed(origin: string, issuer: string): boolean {
  if (origin === issuer || ALLOWED_ORIGINS.has(origin)) return true
  try {
    const u = new URL(origin)
    return u.protocol === 'http:' && LOOPBACK_HOSTNAMES.includes(u.hostname)
  } catch {
    return false
  }
}
