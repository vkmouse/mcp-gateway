import * as backendRepository from '../../../repositories/backendRepository'
import * as toolListService from '../../../services/toolListService'
import { loadConfig } from '../../../utils/config'
import { jsonResponse } from '../../../utils/http'
import { route } from '../../../utils/route'

/**
 * GET /api/backends/<name>/tools：後端內頁列出的工具（名稱不含前綴）、取得時間與是否為舊快取。
 * 登入檢查由 api/_middleware.ts 負責。
 */
export const onRequest = route({
  GET: async ({ request, env, params }) => {
    const backend = await backendRepository.findBackend(env.DB, String(params.name))
    if (!backend) return jsonResponse({ error: 'not_found' }, 404)
    const list = await toolListService.getToolsForBackend(loadConfig(env, request), env.DB, backend)
    return jsonResponse({ tools: list.tools, fetched_at: list.fetchedAt, stale: list.stale })
  },
})
