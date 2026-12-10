import { getIssuer } from '../../utils/config'
import { corsOpen, jsonResponse } from '../../utils/http'
import { protectedResourceMetadata } from '../../utils/oauthMetadata'
import { route } from '../../utils/route'

/** RFC 9728：資源是 /mcp，所以 metadata 在 /.well-known/oauth-protected-resource/mcp。 */
export const onRequest = route({
  GET: ({ request, env }) => corsOpen(jsonResponse(protectedResourceMetadata(getIssuer(env, request)))),
})
