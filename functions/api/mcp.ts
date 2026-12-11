import * as frontendService from '../services/frontendService'
import * as mcpService from '../services/mcpService'
import { verifyAccessAssertion } from '../utils/access'
import { loadConfig } from '../utils/config'
import { jsonResponse } from '../utils/http'
import { rpcError } from '../utils/jsonRpc'
import { ERR } from '../utils/mcpProtocol'
import { originAllowed } from '../utils/origin'
import { route } from '../utils/route'

/**
 * POST /api/mcp：功能與 /mcp 相同，只有驗證不同——不走 OAuth，改看 Cloudflare Access。
 * 給自己在本機呼叫用（不是給外部 AI 助理）：請求帶 Service Token 的 `CF-Access-Client-Id` 與
 * `CF-Access-Client-Secret`，Access 在邊緣驗過才會附上 `Cf-Access-Jwt-Assertion`，這裡再驗它的
 * 簽章、aud、iss 與效期（Access 沒擋到的網址，例如 *.pages.dev，不會有合法的 assertion）。
 * 只認 Service Token：沒有 common_name 的（一般使用者登入）一律 401。
 *
 * 這個路徑在 api/_middleware.ts 的放行名單內，不檢查 cookie；驗證全部在這裡。
 * 401 不帶 WWW-Authenticate：這裡沒有 OAuth 可以引導 client 去授權。
 */
export const onRequest = route({
  POST: async ({ request, env }) => {
    const cfg = loadConfig(env, request)

    const origin = request.headers.get('Origin')
    if (origin !== null && !originAllowed(origin, cfg.issuer)) {
      return rpcError(null, 403, ERR.INVALID_REQUEST, 'Origin not allowed')
    }

    const assertion = request.headers.get('Cf-Access-Jwt-Assertion')
    const subject = assertion ? await verifyAccessAssertion(env, assertion) : null
    if (!subject) return jsonResponse({ error: 'unauthorized' }, 401)

    await frontendService.recordServiceTokenUse(env.DB, subject)
    return mcpService.handleRequest(request, cfg, env.DB)
  },
})
