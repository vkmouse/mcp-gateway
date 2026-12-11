import * as oauthClientService from '../../services/oauthClientService'
import { jsonResponse } from '../../utils/http'
import { route } from '../../utils/route'

/**
 * GET /api/clients：授權中的客戶端與最後一次換發 token 的時間。
 * 登入檢查由 api/_middleware.ts 負責。
 */
export const onRequest = route({
  GET: async ({ env }) => jsonResponse({ clients: await oauthClientService.listClients(env.DB) }),
})
