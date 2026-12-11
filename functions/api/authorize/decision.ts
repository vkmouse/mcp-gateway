import * as oauthAuthorizationService from '../../services/oauthAuthorizationService'
import { getIssuer } from '../../utils/config'
import { buildAuthRedirect, jsonResponse, readJsonBody, sameOriginOk } from '../../utils/http'
import { route } from '../../utils/route'
import { isRecord } from '../../utils/validation'

/**
 * 核准頁送出核准 / 拒絕。成功時回 { redirect }，由管理介面導向 client 的 redirect_uri。
 * 只收同源的 JSON，避免別的網站用表單偷偷送出。
 */
export const onRequest = route({
  POST: async ({ request, env }) => {
    const issuer = getIssuer(env, request)
    if (!sameOriginOk(request, issuer)) return jsonResponse({ error: 'forbidden' }, 403)
    if (!(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) {
      return jsonResponse({ error: 'invalid_request' }, 415)
    }
    const body = await readJsonBody(request)
    if (!isRecord(body) || typeof body.request_id !== 'string' || typeof body.approve !== 'boolean') {
      return jsonResponse({ error: 'invalid_request' }, 400)
    }

    const d = await oauthAuthorizationService.decide(env.DB, body.request_id, body.approve)
    switch (d.kind) {
      case 'approved':
        return jsonResponse({
          status: 'redirect',
          redirect: buildAuthRedirect(d.redirectUri, issuer, d.state, [['code', d.code]]),
        })
      case 'denied':
        return jsonResponse({
          status: 'redirect',
          redirect: buildAuthRedirect(d.redirectUri, issuer, d.state, [['error', 'access_denied']]),
        })
      case 'gone':
        return jsonResponse({ status: 'gone' }, 410)
    }
  },
})
