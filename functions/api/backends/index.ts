import * as backendAdminService from '../../services/backendAdminService'
import { readAdminJson } from '../../utils/adminRequest'
import { loadConfig } from '../../utils/config'
import { jsonResponse } from '../../utils/http'
import { route } from '../../utils/route'

/**
 * GET  /api/backends：後端設定清單（不含 token）。
 * POST /api/backends：新增後端 { name, url, token, enabled? }。
 * 登入檢查由 api/_middleware.ts 負責。
 */
export const onRequest = route({
  GET: async ({ env }) => jsonResponse({ backends: await backendAdminService.listBackendViews(env.DB) }),

  POST: async ({ request, env }) => {
    const input = await readAdminJson(request, env)
    if (!input.ok) return input.response
    const cfg = loadConfig(env, request)
    const r = await backendAdminService.createBackend(env.DB, cfg.backendTokenKey, input.body)
    switch (r.kind) {
      case 'ok':
        return jsonResponse({ backend: r.backend }, 201)
      case 'exists':
        return jsonResponse({ error: 'already_exists', message: '已經有同名的後端。' }, 409)
      case 'invalid':
      case 'not_found':
        return jsonResponse({ error: 'invalid_request', message: r.kind === 'invalid' ? r.message : '請求不正確。' }, 400)
    }
  },
})
