/** 受保護資源（MCP endpoint）的網址，也是 access token 的 audience。 */
export const resourceUrl = (issuer: string): string => `${issuer}/mcp`

/** 401 的 WWW-Authenticate 要指向的 metadata 網址。 */
export const metadataUrl = (issuer: string): string =>
  `${issuer}/.well-known/oauth-protected-resource/mcp`

/** RFC 8707 resource：只接受本服務自己（根網址或 /mcp）。 */
export function resourceOk(r: string, issuer: string): boolean {
  const x = r.replace(/\/+$/, '')
  return x === issuer || x === resourceUrl(issuer)
}

export function protectedResourceMetadata(issuer: string) {
  return {
    resource: resourceUrl(issuer),
    authorization_servers: [issuer],
    bearer_methods_supported: ['header'],
  }
}

export function authorizationServerMetadata(issuer: string) {
  return {
    issuer,
    authorization_response_iss_parameter_supported: true,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    registration_endpoint: `${issuer}/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
  }
}
