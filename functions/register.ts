import * as oauthClientService from './services/oauthClientService'
import { jsonResponse, readJsonBody } from './utils/http'
import { oauthHandler, route } from './utils/route'

/** 動態註冊（RFC 7591）。只發 public client（沒有 secret，靠 PKCE）。 */
export const onRequest = route({
  POST: oauthHandler(async ({ request, env }) => {
    const body = await readJsonBody(request)
    return jsonResponse(await oauthClientService.registerFromMetadata(env.DB, body), 201)
  }),
})
