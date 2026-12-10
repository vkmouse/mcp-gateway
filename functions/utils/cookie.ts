export const ACCESS_COOKIE = 'access_token'
export const REFRESH_COOKIE = 'refresh_token'

/** 從 Cookie header 取出指定名稱的值；沒有回 null。 */
export function getCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
    const eq = part.indexOf('=')
    if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim() || null
  }
  return null
}

/** Set-Cookie 的值。值是 JWT，不需要再編碼。 */
export function appCookie(name: string, value: string, maxAge: number): string {
  return `${name}=${value}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`
}
