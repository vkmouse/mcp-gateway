import * as frontendService from './services/frontendService'
import * as mcpService from './services/mcpService'
import * as oauthTokenService from './services/oauthTokenService'
import { loadConfig } from './utils/config'
import { bearerToken, jsonResponse } from './utils/http'
import { rpcError } from './utils/jsonRpc'
import { ERR } from './utils/mcpProtocol'
import { metadataUrl } from './utils/oauthMetadata'
import { originAllowed } from './utils/origin'
import { route } from './utils/route'

function unauthorized(issuer: string, tokenPresented: boolean): Response {
  const resource = `resource_metadata="${metadataUrl(issuer)}"`
  const challenge = tokenPresented ? `Bearer error="invalid_token", ${resource}` : `Bearer ${resource}`
  return jsonResponse({ error: 'unauthorized' }, 401, { 'WWW-Authenticate': challenge })
}

/**
 * MCP endpoint：兩個世代都只收 POST（新版沒有 GET 與 DELETE，舊世代的這兩個我們不提供，規格允許回 405），
 * 其他 method 由 route() 回 405。這裡只做閘門：設定、Origin、Bearer；協定處理交給 mcpService。
 * 設定有誤時 loadConfig 丟 ConfigError，由 route() 記 log 並回 500 server_misconfigured。
 */
export const onRequest = route({
  POST: async ({ request, env }) => {
    const cfg = loadConfig(env, request)

    const origin = request.headers.get('Origin')
    if (origin !== null && !originAllowed(origin, cfg.issuer)) {
      return rpcError(null, 403, ERR.INVALID_REQUEST, 'Origin not allowed')
    }

    const token = bearerToken(request)
    if (token === null || !(await oauthTokenService.verifyAccessToken(env.DB, token))) {
      return unauthorized(cfg.issuer, token !== null)
    }

    await frontendService.recordOAuthUse(env.DB, token)
    return mcpService.handleRequest(request, cfg, env.DB)
  },
})
