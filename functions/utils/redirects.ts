import { ALLOWED_REDIRECTS, MAX_REDIRECT_URI_LENGTH } from './constants'

/** redirect_uri 是否可註冊：白名單（完全比對）或 loopback。 */
export function redirectAllowed(uri: string): boolean {
  if (uri === '' || uri.length > MAX_REDIRECT_URI_LENGTH || uri.includes('#') || /[\u0000-\u001f\u007f\s]/.test(uri)) {
    return false
  }
  return ALLOWED_REDIRECTS.includes(uri) || isLoopbackRedirect(uri)
}

/**
 * RFC 8252 的 loopback redirect：http://localhost、127.0.0.1、[::1]，可帶任意埠與路徑。
 * 用於 Claude Code CLI 這類本機 client。
 */
export function isLoopbackRedirect(uri: string): boolean {
  if (!uri.startsWith('http://')) return false
  const rest = uri.slice('http://'.length)
  const end = rest.search(/[/?]/)
  const hostport = end === -1 ? rest : rest.slice(0, end)

  let host: string
  let portPart: string
  if (hostport.startsWith('[')) {
    const close = hostport.indexOf(']')
    if (close === -1) return false
    host = hostport.slice(1, close)
    portPart = hostport.slice(close + 1)
  } else {
    const colon = hostport.indexOf(':')
    host = colon === -1 ? hostport : hostport.slice(0, colon)
    portPart = colon === -1 ? '' : hostport.slice(colon)
  }
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) return false
  if (portPart === '') return true
  if (!portPart.startsWith(':')) return false
  const port = portPart.slice(1)
  return port.length > 0 && port.length <= 5 && /^\d+$/.test(port)
}
