import * as frontendService from '../../services/frontendService'
import { jsonResponse } from '../../utils/http'
import { route } from '../../utils/route'

/**
 * GET /api/frontends：連進 gateway 的前端與最後使用時間。
 * 登入檢查由 api/_middleware.ts 負責。
 */
export const onRequest = route({
  GET: async ({ env }) => jsonResponse({ frontends: await frontendService.listFrontends(env.DB) }),
})
