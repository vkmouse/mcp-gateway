import * as oauthAuthorizationService from './services/oauthAuthorizationService'
import { AuthStartError, type AuthQuery } from './services/oauthAuthorizationService'
import { getIssuer } from './utils/config'
import { buildAuthRedirect, redirectResponse } from './utils/http'
import { route } from './utils/route'

/**
 * 授權端點：驗證請求、建立「待核准」紀錄，然後把瀏覽器送到管理介面的核准頁（/approve）。
 * client_id 或 redirect_uri 不可信時絕不能導回 client，只能導到核准頁顯示錯誤。
 */
export const onRequest = route({
  GET: async ({ request, env }) => {
    const issuer = getIssuer(env, request)
    const p = new URL(request.url).searchParams
    const query: AuthQuery = {}
    for (const k of [
      'response_type',
      'client_id',
      'redirect_uri',
      'code_challenge',
      'code_challenge_method',
      'state',
      'resource',
    ] as const) {
      const v = p.get(k)
      if (v !== null) query[k] = v
    }

    try {
      const requestId = await oauthAuthorizationService.beginAuthorization(env.DB, query, issuer)
      return redirectResponse(`${issuer}/approve?rid=${encodeURIComponent(requestId)}`)
    } catch (e) {
      if (!(e instanceof AuthStartError)) throw e
      const d = e.detail
      if (d.kind === 'fatal') return redirectResponse(`${issuer}/approve?error=${encodeURIComponent(d.code)}`)
      return redirectResponse(
        buildAuthRedirect(d.redirectUri, issuer, d.state, [
          ['error', d.error],
          ['error_description', d.desc],
        ]),
      )
    }
  },
})
