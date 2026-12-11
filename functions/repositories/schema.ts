// D1 結構的唯一來源，由 POST /api/initdb 套用。時間一律是 Unix 秒；token 類只存 SHA-256 hex，不存原文。

/** DCR 註冊的 client */
function createOauthClients(db: D1Database): D1PreparedStatement[] {
  return [
    db.prepare(`CREATE TABLE IF NOT EXISTS oauth_clients (
      client_id     TEXT PRIMARY KEY,
      client_name   TEXT NOT NULL,
      redirect_uris TEXT NOT NULL,
      created_at    INTEGER NOT NULL
    )`),
  ]
}

function dropOauthClients(db: D1Database): D1PreparedStatement {
  return db.prepare('DROP TABLE IF EXISTS oauth_clients')
}

/** 待核准的授權請求 */
function createOauthPending(db: D1Database): D1PreparedStatement[] {
  return [
    db.prepare(`CREATE TABLE IF NOT EXISTS oauth_pending (
      request_id     TEXT PRIMARY KEY,
      client_id      TEXT NOT NULL,
      redirect_uri   TEXT NOT NULL,
      state          TEXT,
      code_challenge TEXT NOT NULL,
      expires_at     INTEGER NOT NULL
    )`),
  ]
}

function dropOauthPending(db: D1Database): D1PreparedStatement {
  return db.prepare('DROP TABLE IF EXISTS oauth_pending')
}

/** 授權碼（一次性） */
function createOauthCodes(db: D1Database): D1PreparedStatement[] {
  return [
    db.prepare(`CREATE TABLE IF NOT EXISTS oauth_codes (
      code_hash      TEXT PRIMARY KEY,
      client_id      TEXT NOT NULL,
      redirect_uri   TEXT NOT NULL,
      code_challenge TEXT NOT NULL,
      expires_at     INTEGER NOT NULL
    )`),
  ]
}

function dropOauthCodes(db: D1Database): D1PreparedStatement {
  return db.prepare('DROP TABLE IF EXISTS oauth_codes')
}

/** access token */
function createOauthAccessTokens(db: D1Database): D1PreparedStatement[] {
  return [
    db.prepare(`CREATE TABLE IF NOT EXISTS oauth_access_tokens (
      token_hash TEXT PRIMARY KEY,
      family     TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    )`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_oauth_access_tokens_family ON oauth_access_tokens (family)`),
  ]
}

function dropOauthAccessTokens(db: D1Database): D1PreparedStatement {
  return db.prepare('DROP TABLE IF EXISTS oauth_access_tokens')
}

/** refresh token（每次輪替；used_at 不為空代表已被換掉，用來偵測重用） */
function createOauthRefreshTokens(db: D1Database): D1PreparedStatement[] {
  return [
    db.prepare(`CREATE TABLE IF NOT EXISTS oauth_refresh_tokens (
      token_hash   TEXT PRIMARY KEY,
      client_id    TEXT NOT NULL,
      family       TEXT NOT NULL,
      created_at   INTEGER NOT NULL,
      idle_expires INTEGER NOT NULL,
      abs_expires  INTEGER NOT NULL,
      used_at      INTEGER
    )`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_oauth_refresh_tokens_family ON oauth_refresh_tokens (family)`),
  ]
}

function dropOauthRefreshTokens(db: D1Database): D1PreparedStatement {
  return db.prepare('DROP TABLE IF EXISTS oauth_refresh_tokens')
}

/** 後端清單：name 同時是命名空間前綴；token 以 AES-GCM 加密後存放 */
function createBackends(db: D1Database): D1PreparedStatement[] {
  return [
    db.prepare(`CREATE TABLE IF NOT EXISTS backends (
      name       TEXT PRIMARY KEY,
      url        TEXT NOT NULL,
      token_enc  TEXT NOT NULL,
      enabled    INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`),
  ]
}

function dropBackends(db: D1Database): D1PreparedStatement {
  return db.prepare('DROP TABLE IF EXISTS backends')
}

/** 各後端工具清單的快取（每個後端一列；沒成功抓過就沒有那一列） */
function createToolCache(db: D1Database): D1PreparedStatement[] {
  return [
    db.prepare(`CREATE TABLE IF NOT EXISTS tool_cache (
      backend_name TEXT PRIMARY KEY,
      tools_json   TEXT NOT NULL,
      fetched_at   INTEGER NOT NULL
    )`),
  ]
}

function dropToolCache(db: D1Database): D1PreparedStatement {
  return db.prepare('DROP TABLE IF EXISTS tool_cache')
}

/**
 * 各前端最後一次使用時間。key 是 OAuth 的 client_id，或 `service:<common_name>`（Service Token）。
 * 匯出給 clientUsageRepository：已上線的資料庫沒有這張表時就地補建，不必跑會清空資料的 initdb。
 */
export function createClientUsage(db: D1Database): D1PreparedStatement[] {
  return [
    db.prepare(`CREATE TABLE IF NOT EXISTS client_usage (
      client_key   TEXT PRIMARY KEY,
      last_used_at INTEGER NOT NULL
    )`),
  ]
}

function dropClientUsage(db: D1Database): D1PreparedStatement {
  return db.prepare('DROP TABLE IF EXISTS client_usage')
}

/** 刪掉所有資料表再重建（資料全部清空）。batch 是交易式的，中途失敗會整批還原。 */
export async function resetDatabase(db: D1Database): Promise<void> {
  await db.batch([
    dropOauthClients(db),
    dropOauthPending(db),
    dropOauthCodes(db),
    dropOauthAccessTokens(db),
    dropOauthRefreshTokens(db),
    dropToolCache(db),
    dropBackends(db),
    dropClientUsage(db),
    ...createOauthClients(db),
    ...createOauthPending(db),
    ...createOauthCodes(db),
    ...createOauthAccessTokens(db),
    ...createOauthRefreshTokens(db),
    ...createBackends(db),
    ...createToolCache(db),
    ...createClientUsage(db),
  ])
}
