import * as oauthClientService from '../../services/oauthClientService'
import { readAdminJson } from '../../utils/adminRequest'
import { getIssuer } from '../../utils/config'
import { jsonResponse, sameOriginOk } from '../../utils/http'
import { route } from '../../utils/route'

/**
 * PUT    /api/clients/<client_id>：改名 { client_name }。
 * DELETE /api/clients/<client_id>：解除綁定。
 * 登入檢查由 api/_middleware.ts 負責。
 */
export const onRequest = route({
  PUT: async ({ request, env, params }) => {
    const input = await readAdminJson(request, env)
    if (!input.ok) return input.response
    const r = await oauthClientService.renameClient(env.DB, String(params.id), input.body)
    switch (r.kind) {
      case 'ok':
        return jsonResponse({ client: r.client })
      case 'not_found':
        return jsonResponse({ error: 'not_found' }, 404)
      case 'invalid':
        return jsonResponse({ error: 'invalid_request', message: r.message }, 400)
    }
  },

  DELETE: async ({ request, env, params }) => {
    if (!sameOriginOk(request, getIssuer(env, request))) return jsonResponse({ error: 'forbidden' }, 403)
    const found = await oauthClientService.unbindClient(env.DB, String(params.id))
    return found ? jsonResponse({ status: 'unbound' }) : jsonResponse({ error: 'not_found' }, 404)
  },
})
