import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  exchangeCode,
  grant,
  refresh,
  verifyAccessToken,
  type TokenResponse,
} from '@functions/services/oauthTokenService'
import { ACCESS_TTL, CODE_TTL, REFRESH_ABS, REFRESH_IDLE, REUSE_GRACE } from '@functions/utils/constants'
import { sha256Hex } from '@functions/utils/crypto'
import { ConfigError, OAuthError } from '@functions/utils/errors'
import { ISSUER } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { makePkce, REDIRECT_URI } from '@tests/helpers/oauth'
import { authorizeClient, newClient, signIn } from '@tests/helpers/oauthFlow'
import { freezeTime, T0 } from '@tests/helpers/time'

/** 取出 promise 被 reject 的 OAuthError，順便確認真的是 OAuthError。 */
async function oauthError(promise: Promise<unknown>): Promise<OAuthError> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(OAuthError)
  return err as OAuthError
}

describe('oauthTokenService', () => {
  let db: TestDb
  let clock: ReturnType<typeof freezeTime>

  beforeEach(async () => {
    db = await createTestDb()
    clock = freezeTime()
  })

  const refreshRow = async (token: string) =>
    db.prepare('SELECT * FROM oauth_refresh_tokens WHERE token_hash = ?').bind(await sha256Hex(token)).first<{
      token_hash: string
      client_id: string
      family: string
      created_at: number
      idle_expires: number
      abs_expires: number
      used_at: number | null
    }>()
  const count = (table: string) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>('n')

  describe('exchangeCode（授權碼換 token）', () => {
    it('成功：回傳 access / refresh token 與 expires_in', async () => {
      const { tokens } = await signIn(db)
      expect(tokens).toEqual({
        access_token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        refresh_token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        expires_in: ACCESS_TTL,
      })
      expect(tokens.access_token).not.toBe(tokens.refresh_token)
    })

    it('token 只存雜湊，不存明文', async () => {
      const { tokens } = await signIn(db)
      const stored = JSON.stringify([
        await db.prepare('SELECT * FROM oauth_access_tokens').all(),
        await db.prepare('SELECT * FROM oauth_refresh_tokens').all(),
      ])
      expect(stored).toContain(await sha256Hex(tokens.access_token))
      expect(stored).not.toContain(tokens.access_token)
      expect(stored).not.toContain(tokens.refresh_token)
    })

    it('access token 的有效期是 ACCESS_TTL', async () => {
      const { tokens } = await signIn(db)
      const exp = await db
        .prepare('SELECT expires_at FROM oauth_access_tokens WHERE token_hash = ?')
        .bind(await sha256Hex(tokens.access_token))
        .first('expires_at')
      expect(exp).toBe(T0 + ACCESS_TTL)
    })

    it('refresh token 有閒置期限與絕對期限，並屬於一條新的授權鏈', async () => {
      const { client, tokens } = await signIn(db)
      expect(await refreshRow(tokens.refresh_token)).toEqual({
        token_hash: await sha256Hex(tokens.refresh_token),
        client_id: client.client_id,
        family: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        created_at: T0,
        idle_expires: T0 + REFRESH_IDLE,
        abs_expires: T0 + REFRESH_ABS,
        used_at: null,
      })
    })

    it('不同次登入屬於不同的授權鏈', async () => {
      const a = await signIn(db)
      const b = await signIn(db)
      expect((await refreshRow(a.tokens.refresh_token))!.family).not.toBe(
        (await refreshRow(b.tokens.refresh_token))!.family,
      )
    })

    it('順手清掉已過期的 access / refresh token', async () => {
      db.sqlite.prepare("INSERT INTO oauth_access_tokens VALUES ('old-a', 'f', ?)").run(T0 - 1)
      db.sqlite.prepare("INSERT INTO oauth_refresh_tokens VALUES ('old-r', 'c', 'f', 1, ?, ?, NULL)").run(T0 - 1, T0 + 1)
      await signIn(db)
      expect(await count('oauth_access_tokens')).toBe(1)
      expect(await count('oauth_refresh_tokens')).toBe(1)
    })

    it('記錄 log', async () => {
      await signIn(db)
      expect(console.log).toHaveBeenCalledWith('[oauth] 已發出 token（授權碼交換）')
    })

    describe('授權碼', () => {
      it('不存在或亂填 → invalid_grant', async () => {
        const client = await newClient(db)
        const e = await oauthError(exchangeCode(db, client.client_id, 'nope', REDIRECT_URI, makePkce().verifier))
        expect(e).toMatchObject({ code: 'invalid_grant', status: 400 })
      })

      it('只能用一次：第二次拿同一個 code 換 → invalid_grant', async () => {
        const client = await newClient(db)
        const { code, verifier } = await authorizeClient(db, client.client_id)
        await exchangeCode(db, client.client_id, code, REDIRECT_URI, verifier)
        const e = await oauthError(exchangeCode(db, client.client_id, code, REDIRECT_URI, verifier))
        expect(e.code).toBe('invalid_grant')
      })

      it('同時送出兩次，只有一個成功、只發一組 token', async () => {
        const client = await newClient(db)
        const { code, verifier } = await authorizeClient(db, client.client_id)
        const results = await Promise.allSettled([
          exchangeCode(db, client.client_id, code, REDIRECT_URI, verifier),
          exchangeCode(db, client.client_id, code, REDIRECT_URI, verifier),
        ])
        expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
        expect(await count('oauth_refresh_tokens')).toBe(1)
      })

      it('驗證失敗也算用掉：先送錯的 verifier，再送對的也不行', async () => {
        const client = await newClient(db)
        const { code, verifier } = await authorizeClient(db, client.client_id)
        await oauthError(exchangeCode(db, client.client_id, code, REDIRECT_URI, makePkce().verifier))
        const e = await oauthError(exchangeCode(db, client.client_id, code, REDIRECT_URI, verifier))
        expect(e.code).toBe('invalid_grant')
      })

      it('超過 CODE_TTL 就過期 → invalid_grant', async () => {
        const client = await newClient(db)
        const { code, verifier } = await authorizeClient(db, client.client_id)
        clock.advance(CODE_TTL)
        const e = await oauthError(exchangeCode(db, client.client_id, code, REDIRECT_URI, verifier))
        expect(e.code).toBe('invalid_grant')
      })

      it('還沒到 CODE_TTL 仍然有效', async () => {
        const client = await newClient(db)
        const { code, verifier } = await authorizeClient(db, client.client_id)
        clock.advance(CODE_TTL - 1)
        await expect(exchangeCode(db, client.client_id, code, REDIRECT_URI, verifier)).resolves.toBeDefined()
      })
    })

    describe('綁定檢查', () => {
      it('client_id 不是拿到 code 的那個 client → invalid_grant', async () => {
        const owner = await newClient(db)
        const other = await newClient(db)
        const { code, verifier } = await authorizeClient(db, owner.client_id)
        const e = await oauthError(exchangeCode(db, other.client_id, code, REDIRECT_URI, verifier))
        expect(e.code).toBe('invalid_grant')
      })

      it('redirect_uri 與授權時不同 → invalid_grant', async () => {
        const client = await newClient(db)
        const { code, verifier } = await authorizeClient(db, client.client_id)
        const e = await oauthError(exchangeCode(db, client.client_id, code, 'http://127.0.0.1:1/other', verifier))
        expect(e.code).toBe('invalid_grant')
      })

      it('client 已被刪除 → invalid_client', async () => {
        const client = await newClient(db)
        const { code, verifier } = await authorizeClient(db, client.client_id)
        db.sqlite.exec('DELETE FROM oauth_clients')
        const e = await oauthError(exchangeCode(db, client.client_id, code, REDIRECT_URI, verifier))
        expect(e).toMatchObject({ code: 'invalid_client', status: 400 })
      })
    })

    describe('PKCE', () => {
      it('verifier 錯誤 → invalid_grant', async () => {
        const client = await newClient(db)
        const { code } = await authorizeClient(db, client.client_id)
        const e = await oauthError(exchangeCode(db, client.client_id, code, REDIRECT_URI, makePkce().verifier))
        expect(e.code).toBe('invalid_grant')
      })

      it('verifier 格式不符（太短）→ invalid_grant', async () => {
        const client = await newClient(db)
        const { code } = await authorizeClient(db, client.client_id)
        const e = await oauthError(exchangeCode(db, client.client_id, code, REDIRECT_URI, 'short'))
        expect(e.code).toBe('invalid_grant')
      })

      it('所有失敗都回同一個 invalid_grant 說明，不洩漏是哪個條件不成立', async () => {
        const client = await newClient(db)
        const a = await authorizeClient(db, client.client_id)
        const b = await authorizeClient(db, client.client_id)
        const badVerifier = await oauthError(exchangeCode(db, client.client_id, a.code, REDIRECT_URI, makePkce().verifier))
        const badRedirect = await oauthError(exchangeCode(db, client.client_id, b.code, 'http://127.0.0.1:1/x', b.verifier))
        expect(badVerifier.desc).toBe(badRedirect.desc)
      })
    })
  })

  describe('refresh（refresh token 輪替）', () => {
    let client: { client_id: string }
    let first: TokenResponse

    beforeEach(async () => {
      ;({ client, tokens: first } = await signIn(db))
    })

    it('成功：換到一組全新的 token，舊的 refresh token 標記為已使用', async () => {
      clock.advance(60)
      const next = await refresh(db, client.client_id, first.refresh_token)

      expect(next.access_token).not.toBe(first.access_token)
      expect(next.refresh_token).not.toBe(first.refresh_token)
      expect(next.expires_in).toBe(ACCESS_TTL)
      expect((await refreshRow(first.refresh_token))!.used_at).toBe(T0 + 60)
      expect((await refreshRow(next.refresh_token))!.used_at).toBeNull()
    })

    it('新舊 refresh token 屬於同一條授權鏈，絕對期限不會因為輪替而延長', async () => {
      clock.advance(60)
      const next = await refresh(db, client.client_id, first.refresh_token)
      const a = (await refreshRow(first.refresh_token))!
      const b = (await refreshRow(next.refresh_token))!
      expect(b.family).toBe(a.family)
      expect(b.abs_expires).toBe(a.abs_expires)
      expect(b.idle_expires).toBe(T0 + 60 + REFRESH_IDLE)
    })

    it('閒置期限不會超過絕對期限', async () => {
      clock.advance(REFRESH_ABS - 100) // 離絕對期限只剩 100 秒
      db.sqlite.prepare('UPDATE oauth_refresh_tokens SET idle_expires = ?').run(T0 + REFRESH_ABS + 1000)
      const next = await refresh(db, client.client_id, first.refresh_token)
      expect((await refreshRow(next.refresh_token))!.idle_expires).toBe(T0 + REFRESH_ABS)
    })

    it('新的 access token 可以用，舊的也還沒過期所以仍可用', async () => {
      const next = await refresh(db, client.client_id, first.refresh_token)
      expect(await verifyAccessToken(db, next.access_token)).toBe(true)
      expect(await verifyAccessToken(db, first.access_token)).toBe(true)
    })

    it('可以連續輪替下去', async () => {
      let token = first.refresh_token
      for (let i = 0; i < 3; i++) {
        clock.advance(60)
        token = (await refresh(db, client.client_id, token)).refresh_token
      }
      expect(await count('oauth_refresh_tokens')).toBe(4)
    })

    describe('驗證失敗（一律 invalid_grant）', () => {
      it('token 不存在', async () => {
        expect((await oauthError(refresh(db, client.client_id, 'nope'))).code).toBe('invalid_grant')
      })

      it('client_id 不符，而且不會因此把 token 標記為已使用', async () => {
        const other = await newClient(db)
        expect((await oauthError(refresh(db, other.client_id, first.refresh_token))).code).toBe('invalid_grant')
        expect((await refreshRow(first.refresh_token))!.used_at).toBeNull()
      })

      it('閒置期限到了（idle_expires <= 現在），並順手刪掉這筆', async () => {
        clock.advance(REFRESH_IDLE)
        expect((await oauthError(refresh(db, client.client_id, first.refresh_token))).code).toBe('invalid_grant')
        expect(await refreshRow(first.refresh_token)).toBeNull()
      })

      it('閒置期限前一秒還有效', async () => {
        clock.advance(REFRESH_IDLE - 1)
        await expect(refresh(db, client.client_id, first.refresh_token)).resolves.toBeDefined()
      })

      it('絕對期限到了（abs_expires <= 現在），並順手刪掉這筆', async () => {
        db.sqlite.prepare('UPDATE oauth_refresh_tokens SET idle_expires = ?, abs_expires = ?').run(T0 + 9999, T0 + 100)
        clock.advance(100)
        expect((await oauthError(refresh(db, client.client_id, first.refresh_token))).code).toBe('invalid_grant')
        expect(await refreshRow(first.refresh_token)).toBeNull()
      })
    })

    describe('重複使用已換掉的 refresh token', () => {
      it(`在 ${REUSE_GRACE} 秒寬限內（client 平行重試）：只拒絕這一次，授權鏈不受影響`, async () => {
        const next = await refresh(db, client.client_id, first.refresh_token)
        clock.advance(REUSE_GRACE)

        expect((await oauthError(refresh(db, client.client_id, first.refresh_token))).code).toBe('invalid_grant')
        expect(await refreshRow(next.refresh_token)).not.toBeNull()
        expect(await verifyAccessToken(db, next.access_token)).toBe(true)
        await expect(refresh(db, client.client_id, next.refresh_token)).resolves.toBeDefined()
      })

      it(`超過寬限（${REUSE_GRACE + 1} 秒）：視為外洩，整條授權鏈（refresh 與 access）全部作廢`, async () => {
        const next = await refresh(db, client.client_id, first.refresh_token)
        clock.advance(REUSE_GRACE + 1)

        expect((await oauthError(refresh(db, client.client_id, first.refresh_token))).code).toBe('invalid_grant')

        expect(await count('oauth_refresh_tokens')).toBe(0)
        expect(await verifyAccessToken(db, first.access_token)).toBe(false)
        expect(await verifyAccessToken(db, next.access_token)).toBe(false)
        expect((await oauthError(refresh(db, client.client_id, next.refresh_token))).code).toBe('invalid_grant')
      })

      it('作廢只影響被重用的那一條鏈，其他登入不受影響', async () => {
        const other = await signIn(db)
        await refresh(db, client.client_id, first.refresh_token)
        clock.advance(REUSE_GRACE + 1)
        await oauthError(refresh(db, client.client_id, first.refresh_token))

        expect(await verifyAccessToken(db, other.tokens.access_token)).toBe(true)
        expect(await refreshRow(other.tokens.refresh_token)).not.toBeNull()
      })

      it('記錄偵測到重用的 log', async () => {
        await refresh(db, client.client_id, first.refresh_token)
        clock.advance(REUSE_GRACE + 1)
        await oauthError(refresh(db, client.client_id, first.refresh_token))
        expect(console.log).toHaveBeenCalledWith('[oauth] 偵測到 refresh token 被重用，已作廢整條授權鏈')
      })
    })

    it('同時用同一個 refresh token 換兩次，只有一個成功，鏈上只多一組新 token', async () => {
      const results = await Promise.allSettled([
        refresh(db, client.client_id, first.refresh_token),
        refresh(db, client.client_id, first.refresh_token),
      ])
      expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
      expect(await count('oauth_refresh_tokens')).toBe(2)
    })
  })

  describe('grant（解析 /token 的表單並分派）', () => {
    const issuer = () => ISSUER
    const form = (fields: Record<string, string>) => new URLSearchParams(fields)

    it('authorization_code：依表單換 token', async () => {
      const client = await newClient(db)
      const { code, verifier } = await authorizeClient(db, client.client_id)
      const res = await grant(
        db,
        form({
          grant_type: 'authorization_code',
          client_id: client.client_id,
          code,
          redirect_uri: REDIRECT_URI,
          code_verifier: verifier,
        }),
        issuer,
      )
      expect(res.access_token).toBeTruthy()
    })

    it('refresh_token：依表單輪替', async () => {
      const { client, tokens } = await signIn(db)
      const res = await grant(
        db,
        form({ grant_type: 'refresh_token', client_id: client.client_id, refresh_token: tokens.refresh_token }),
        issuer,
      )
      expect(res.refresh_token).not.toBe(tokens.refresh_token)
    })

    it.each([
      ['沒有 grant_type', {}],
      ['不支援的 grant_type', { grant_type: 'password' }],
      ['client_credentials', { grant_type: 'client_credentials' }],
    ])('%s → unsupported_grant_type', async (_label, fields) => {
      expect((await oauthError(grant(db, form(fields), issuer))).code).toBe('unsupported_grant_type')
    })

    describe('必填欄位', () => {
      it.each(['client_id', 'code', 'redirect_uri', 'code_verifier'])('authorization_code 缺 %s → invalid_request', async (missing) => {
        const fields: Record<string, string> = {
          grant_type: 'authorization_code',
          client_id: 'c',
          code: 'x',
          redirect_uri: 'u',
          code_verifier: 'v',
        }
        delete fields[missing]
        const e = await oauthError(grant(db, form(fields), issuer))
        expect(e).toMatchObject({ code: 'invalid_request', desc: `Missing parameter: ${missing}` })
      })

      it.each(['client_id', 'refresh_token'])('refresh_token 缺 %s → invalid_request', async (missing) => {
        const fields: Record<string, string> = { grant_type: 'refresh_token', client_id: 'c', refresh_token: 'x' }
        delete fields[missing]
        expect((await oauthError(grant(db, form(fields), issuer))).code).toBe('invalid_request')
      })

      it('空字串視為沒帶', async () => {
        const e = await oauthError(grant(db, form({ grant_type: 'refresh_token', client_id: '', refresh_token: 'x' }), issuer))
        expect(e).toMatchObject({ code: 'invalid_request', desc: 'Missing parameter: client_id' })
      })
    })

    it('同一個欄位出現兩次 → invalid_request（規格不允許重複）', async () => {
      const f = form({ grant_type: 'refresh_token', client_id: 'c', refresh_token: 'x' })
      f.append('client_id', 'again')
      expect(await oauthError(grant(db, f, issuer))).toMatchObject({
        code: 'invalid_request',
        desc: 'Parameter client_id must not repeat',
      })
    })

    describe('resource（RFC 8707）', () => {
      const refreshForm = (extra: Record<string, string> = {}) =>
        form({ grant_type: 'refresh_token', client_id: 'c', refresh_token: 'nope', ...extra })

      it('指向別的資源 → invalid_target，而且在處理 grant_type 之前就擋掉', async () => {
        const e = await oauthError(grant(db, refreshForm({ resource: 'https://other.example' }), issuer))
        expect(e.code).toBe('invalid_target')
      })

      it('指向本服務時通過（之後才因為 token 不存在而失敗）', async () => {
        const e = await oauthError(grant(db, refreshForm({ resource: `${ISSUER}/mcp` }), issuer))
        expect(e.code).toBe('invalid_grant')
      })

      it('沒帶 resource 就不會去取 issuer', async () => {
        const getIssuer = vi.fn(() => ISSUER)
        await oauthError(grant(db, refreshForm(), getIssuer))
        expect(getIssuer).not.toHaveBeenCalled()
      })

      it('PUBLIC_URL 設定錯誤時，沒帶 resource 的請求照常處理；帶了才會丟 ConfigError', async () => {
        const broken = () => {
          throw new ConfigError('PUBLIC_URL 不合法')
        }
        expect((await oauthError(grant(db, refreshForm(), broken))).code).toBe('invalid_grant')
        await expect(grant(db, refreshForm({ resource: ISSUER }), broken)).rejects.toThrow(ConfigError)
      })
    })
  })

  describe('verifyAccessToken', () => {
    it('有效的 access token 回 true', async () => {
      const { tokens } = await signIn(db)
      expect(await verifyAccessToken(db, tokens.access_token)).toBe(true)
    })

    it('不認得的 token 回 false', async () => {
      expect(await verifyAccessToken(db, 'nope')).toBe(false)
    })

    it('空字串與過長的 token（> 512 字元）直接回 false', async () => {
      expect(await verifyAccessToken(db, '')).toBe(false)
      expect(await verifyAccessToken(db, 'a'.repeat(513))).toBe(false)
      expect(await verifyAccessToken(db, 'a'.repeat(512))).toBe(false)
    })

    it('refresh token 不能當 access token 用', async () => {
      const { tokens } = await signIn(db)
      expect(await verifyAccessToken(db, tokens.refresh_token)).toBe(false)
    })

    it('過期的 token 回 false，並順手刪掉', async () => {
      const { tokens } = await signIn(db)
      clock.advance(ACCESS_TTL)
      expect(await verifyAccessToken(db, tokens.access_token)).toBe(false)
      expect(await count('oauth_access_tokens')).toBe(0)
    })

    it('到期前一秒還有效', async () => {
      const { tokens } = await signIn(db)
      clock.advance(ACCESS_TTL - 1)
      expect(await verifyAccessToken(db, tokens.access_token)).toBe(true)
    })
  })
})
