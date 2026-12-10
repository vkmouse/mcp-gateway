// 數值沿用 mcp-hub（Rust）現行的設定。時間單位是秒。
export const CODE_TTL = 600
export const ACCESS_TTL = 3600
export const REFRESH_IDLE = 30 * 86400
export const REFRESH_ABS = 180 * 86400
/** 剛換掉的 refresh token 在這個秒數內被再次送來，視為 client 平行重試：只拒絕、不作廢整條鏈。 */
export const REUSE_GRACE = 10
export const PENDING_TTL = 600

export const MAX_CLIENTS = 100
export const MAX_PENDING = 200
export const MAX_CODES = 200
export const MAX_FAILS = 5
export const LOCK_SECS = 300

/** 請求內容的長度上限。 */
export const MAX_REDIRECT_URIS = 5
export const MAX_REDIRECT_URI_LENGTH = 512
export const MAX_CLIENT_NAME_LENGTH = 100
export const MAX_STATE_LENGTH = 1024
export const MAX_REQUEST_ID_LENGTH = 128
export const MAX_TOKEN_LENGTH = 512
/** 註冊、token、核准這類小型 OAuth 請求的 body 上限（位元組）。 */
export const MAX_SMALL_BODY_BYTES = 16 * 1024

/** 本機 loopback 的主機名稱（URL.hostname 的寫法，IPv6 帶方括號）。PUBLIC_URL 與 Origin 檢查共用。 */
export const LOOPBACK_HOSTNAMES: readonly string[] = ['localhost', '127.0.0.1', '[::1]']

/** 允許註冊的 redirect_uri（完全比對）；另外允許 loopback。 */
export const ALLOWED_REDIRECTS: readonly string[] = [
  'https://chatgpt.com/connector_platform_oauth_redirect',
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
]

export const now = (): number => Math.floor(Date.now() / 1000)

/** 後端設定的長度上限。 */
export const MAX_BACKEND_URL_LENGTH = 2048
/** 後端 token 長度上限；沿用 MAX_TOKEN_LENGTH 的量級。 */
export const MAX_BACKEND_TOKEN_LENGTH = 512
