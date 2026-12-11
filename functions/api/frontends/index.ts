import * as oauthClientService from '../../services/oauthClientService'
import { jsonResponse } from '../../utils/http'
import { route } from '../../utils/route'

/**
 * GET /api/frontends：授權中的 AI 助理與最後一次換發 token 的時間。
 * 登入檢查由 api/_middleware.ts 負責。
 */
export const onRequest = route({
  GET: async ({ env }) => jsonResponse({ frontends: await oauthClientService.listFrontends(env.DB) }),
})
