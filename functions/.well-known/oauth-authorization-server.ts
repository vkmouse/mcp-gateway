import { getIssuer } from '../utils/config'
import { corsOpen, jsonResponse } from '../utils/http'
import { authorizationServerMetadata } from '../utils/oauthMetadata'
import { route } from '../utils/route'

export const onRequest = route({
  GET: ({ request, env }) => corsOpen(jsonResponse(authorizationServerMetadata(getIssuer(env, request)))),
})
