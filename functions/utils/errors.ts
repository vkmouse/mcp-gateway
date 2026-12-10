export class OAuthError extends Error {
  constructor(
    public readonly code: string,
    /** 依 RFC 6749 只放 ASCII。 */
    public readonly desc: string,
    public readonly status = 400,
  ) {
    super(`${code}: ${desc}`)
  }
}

export const invalidGrant = (): OAuthError =>
  new OAuthError('invalid_grant', 'The grant is invalid, expired or already used')

/** 設定缺漏或不合法：對外一律回 500，細節只進 log。 */
export class ConfigError extends Error {}
