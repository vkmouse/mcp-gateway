import { verifyAccessAssertion } from '../../utils/access'
import { ACCESS_COOKIE, appCookie, REFRESH_COOKIE } from '../../utils/cookie'
import { jsonResponse } from '../../utils/http'
import { APP_ACCESS_TTL, APP_REFRESH_TTL, signAppToken } from '../../utils/jwt'
import { route } from '../../utils/route'

/**
 * 網頁登入。這個路徑要放在 Cloudflare Access 後面：Access 驗過 Service Token 才會帶上
 * Cf-Access-Jwt-Assertion，這裡驗它的簽章後發本服務自己的 cookie。
 */
export const onRequest = route({
  GET: async ({ request, env }) => {
    const assertion = request.headers.get('Cf-Access-Jwt-Assertion')
    const subject = assertion ? await verifyAccessAssertion(env, assertion) : null
    if (!subject) return jsonResponse({ error: 'unauthorized' }, 401)

    const response = jsonResponse({ status: 'ok' })
    response.headers.append('Set-Cookie', appCookie(ACCESS_COOKIE, await signAppToken(env, subject, 'access'), APP_ACCESS_TTL))
    response.headers.append('Set-Cookie', appCookie(REFRESH_COOKIE, await signAppToken(env, subject, 'refresh'), APP_REFRESH_TTL))
    return response
  },
})
