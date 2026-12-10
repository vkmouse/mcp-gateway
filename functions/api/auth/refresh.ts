import { ACCESS_COOKIE, appCookie, getCookie, REFRESH_COOKIE } from '../../utils/cookie'
import { jsonResponse } from '../../utils/http'
import { APP_ACCESS_TTL, signAppToken, verifyAppToken } from '../../utils/jwt'
import { route } from '../../utils/route'

/** 用 refresh_token cookie 換新的 access token；refresh token 不輪替。 */
export const onRequest = route({
  POST: async ({ request, env }) => {
    const token = getCookie(request, REFRESH_COOKIE)
    const subject = token ? await verifyAppToken(env, token, 'refresh') : null
    if (!subject) return jsonResponse({ error: 'unauthorized' }, 401)

    const response = jsonResponse({ status: 'ok' })
    response.headers.append('Set-Cookie', appCookie(ACCESS_COOKIE, await signAppToken(env, subject, 'access'), APP_ACCESS_TTL))
    return response
  },
})
