import { getIssuer } from '../../utils/config'
import { corsOpen, jsonResponse } from '../../utils/http'
import { protectedResourceMetadata } from '../../utils/oauthMetadata'
import { route } from '../../utils/route'

/** 有些 client 會先試不帶路徑的版本，回同一份內容。 */
export const onRequest = route({
  GET: ({ request, env }) => corsOpen(jsonResponse(protectedResourceMetadata(getIssuer(env, request)))),
})
