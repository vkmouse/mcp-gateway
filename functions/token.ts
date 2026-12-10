import * as oauthTokenService from './services/oauthTokenService'
import { getIssuer } from './utils/config'
import { MAX_SMALL_BODY_BYTES } from './utils/constants'
import { jsonResponse, readLimitedText } from './utils/http'
import { OAuthError } from './utils/errors'
import { oauthHandler, route } from './utils/route'

export const onRequest = route({
  POST: oauthHandler(async ({ request, env }) => {
    const type = request.headers.get('Content-Type') ?? ''
    if (!type.toLowerCase().startsWith('application/x-www-form-urlencoded')) {
      throw new OAuthError('invalid_request', 'Content-Type must be application/x-www-form-urlencoded')
    }
    const text = await readLimitedText(request, MAX_SMALL_BODY_BYTES)
    if (text === null) throw new OAuthError('invalid_request', 'Request body too large')
    const form = new URLSearchParams(text)

    const tokens = await oauthTokenService.grant(env.DB, form, () => getIssuer(env, request))
    return jsonResponse({ ...tokens, token_type: 'Bearer' })
  }),
})
