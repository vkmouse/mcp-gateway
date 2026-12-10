export interface Env {
  DB: D1Database
  /** Cloudflare Access 的 team domain，含 https://。網頁登入與 /api/mcp 用。 */
  ACCESS_TEAM_DOMAIN?: string
  /** 保護 /api/auth/* 與 /api/mcp 的 Access 應用程式 AUD tag。 */
  ACCESS_AUD?: string
  /** 網頁登入 cookie 的簽章金鑰（secret，至少 32 字元）。 */
  APP_JWT_SECRET?: string
  /** 後端 token 的加密金鑰（secret，至少 32 字元）。以 AES-GCM 加密後存進 D1 的 backends.token_enc。 */
  BACKEND_TOKEN_KEY: string
  /** 對外網址，當作 OAuth issuer；沒設就用請求的 origin。 */
  PUBLIC_URL?: string
  /** 工具清單快取的新鮮時間（毫秒），預設 300000。 */
  TOOLS_CACHE_FRESH_MS?: string
  /** 呼叫後端的逾時（毫秒），預設 300000。claude.ai 單次工具呼叫上限約 240 秒，設更久沒有意義。 */
  BACKEND_TIMEOUT_MS?: string
}
