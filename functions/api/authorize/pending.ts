import * as oauthAuthorizationService from '../../services/oauthAuthorizationService'
import { MAX_REQUEST_ID_LENGTH } from '../../utils/constants'
import { jsonResponse } from '../../utils/http'
import { route } from '../../utils/route'

/** 核准頁用：查一筆待核准請求要顯示的資訊（client 名稱與 redirect_uri）。 */
export const onRequest = route({
  GET: async ({ request, env }) => {
    const rid = new URL(request.url).searchParams.get('rid') ?? ''
    if (rid === '' || rid.length > MAX_REQUEST_ID_LENGTH) return jsonResponse({ error: 'gone' }, 404)
    const view = await oauthAuthorizationService.pendingView(env.DB, rid)
    return view ? jsonResponse(view) : jsonResponse({ error: 'gone' }, 404)
  },
})
