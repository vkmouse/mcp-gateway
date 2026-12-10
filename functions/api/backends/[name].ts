import * as backendAdminService from '../../services/backendAdminService'
import { readAdminJson } from '../../utils/adminRequest'
import { getIssuer, loadConfig } from '../../utils/config'
import { jsonResponse, sameOriginOk } from '../../utils/http'
import { route } from '../../utils/route'

/**
 * PUT    /api/backends/<name>：編輯 { url?, token?, enabled? }；token 留空代表不變更。
 * DELETE /api/backends/<name>：刪除。
 * 登入檢查由 api/_middleware.ts 負責。
 */
export const onRequest = route({
  PUT: async ({ request, env, params }) => {
    const name = String(params.name)
    const input = await readAdminJson(request, env)
    if (!input.ok) return input.response
    const cfg = loadConfig(env, request)
    const r = await backendAdminService.updateBackend(env.DB, cfg.backendTokenKey, name, input.body)
    switch (r.kind) {
      case 'ok':
        return jsonResponse({ backend: r.backend })
      case 'not_found':
        return jsonResponse({ error: 'not_found' }, 404)
      case 'invalid':
      case 'exists':
        return jsonResponse({ error: 'invalid_request', message: r.kind === 'invalid' ? r.message : '請求不正確。' }, 400)
    }
  },

  DELETE: async ({ request, env, params }) => {
    if (!sameOriginOk(request, getIssuer(env, request))) return jsonResponse({ error: 'forbidden' }, 403)
    const removed = await backendAdminService.removeBackend(env.DB, String(params.name))
    return removed ? jsonResponse({ status: 'deleted' }) : jsonResponse({ error: 'not_found' }, 404)
  },
})
