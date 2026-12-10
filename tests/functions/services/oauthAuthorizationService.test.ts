import { beforeEach, describe, expect, it } from 'vitest'

import {
  AuthStartError,
  beginAuthorization,
  decide,
  pendingView,
  type AuthQuery,
} from '@functions/services/oauthAuthorizationService'
import { CODE_TTL, MAX_CODES, MAX_PENDING, PENDING_TTL } from '@functions/utils/constants'
import { sha256Hex } from '@functions/utils/crypto'
import { ISSUER } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { makePkce, REDIRECT_URI } from '@tests/helpers/oauth'
import { newClient } from '@tests/helpers/oauthFlow'
import { freezeTime, T0 } from '@tests/helpers/time'

describe('oauthAuthorizationService', () => {
  let db: TestDb
  let clock: ReturnType<typeof freezeTime>
  let clientId: string
  let challenge: string

  beforeEach(async () => {
    db = await createTestDb()
    clock = freezeTime()
    clientId = (await newClient(db)).client_id
    challenge = makePkce().challenge
  })

  /** 一組合法的 /authorize 參數；個別測試用 overrides 改掉要測的欄位。 */
  const query = (overrides: Partial<AuthQuery> = {}): AuthQuery => ({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'xyz',
    ...overrides,
  })

  const begin = (overrides: Partial<AuthQuery> = {}) => beginAuthorization(db, query(overrides), ISSUER)

  /** 取出 beginAuthorization 丟出的 AuthStartError 內容。 */
  async function startError(overrides: Partial<AuthQuery> = {}) {
    const err = await begin(overrides).then(
      () => null,
      (e: unknown) => e,
    )
    expect(err).toBeInstanceOf(AuthStartError)
    return (err as AuthStartError).detail
  }

  const pendingCount = () => db.prepare('SELECT COUNT(*) AS n FROM oauth_pending').first<number>('n')
  const codeCount = () => db.prepare('SELECT COUNT(*) AS n FROM oauth_codes').first<number>('n')

  describe('beginAuthorization', () => {
    it('通過驗證就建立待核准請求，回傳 43 字元的 request_id', async () => {
      const id = await begin()
      expect(id).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(await db.prepare('SELECT * FROM oauth_pending WHERE request_id = ?').bind(id).first()).toEqual({
        request_id: id,
        client_id: clientId,
        redirect_uri: REDIRECT_URI,
        state: 'xyz',
        code_challenge: challenge,
        expires_at: T0 + PENDING_TTL,
      })
    })

    it('沒帶 state 時存 null', async () => {
      const id = await begin({ state: undefined })
      expect(await db.prepare('SELECT state FROM oauth_pending WHERE request_id = ?').bind(id).first('state')).toBeNull()
    })

    it('resource 指向本服務時通過', async () => {
      await expect(begin({ resource: `${ISSUER}/mcp` })).resolves.toBeDefined()
    })

    describe('fatal：client_id 或 redirect_uri 不可信，只能顯示錯誤、不能重新導向', () => {
      it('沒帶 client_id → unknown_client', async () => {
        expect(await startError({ client_id: undefined })).toEqual({ kind: 'fatal', code: 'unknown_client' })
      })

      it('client_id 不存在 → unknown_client', async () => {
        expect(await startError({ client_id: 'ghost' })).toEqual({ kind: 'fatal', code: 'unknown_client' })
      })

      it('沒帶 redirect_uri → bad_redirect', async () => {
        expect(await startError({ redirect_uri: undefined })).toEqual({ kind: 'fatal', code: 'bad_redirect' })
      })

      it('redirect_uri 不是這個 client 註冊過的 → bad_redirect（即使它本身合法）', async () => {
        expect(await startError({ redirect_uri: 'http://127.0.0.1:1234/other' })).toEqual({
          kind: 'fatal',
          code: 'bad_redirect',
        })
      })

      it('state 超過 1024 字元 → state_too_long（剛好 1024 可以）', async () => {
        expect(await startError({ state: 'x'.repeat(1025) })).toEqual({ kind: 'fatal', code: 'state_too_long' })
        await expect(begin({ state: 'x'.repeat(1024) })).resolves.toBeDefined()
      })
    })

    describe('redirect：redirect_uri 可信，錯誤要帶回 client', () => {
      it.each([
        ['response_type 不是 code', { response_type: 'token' }, 'unsupported_response_type'],
        ['沒帶 response_type', { response_type: undefined }, 'unsupported_response_type'],
        ['沒帶 code_challenge', { code_challenge: undefined }, 'invalid_request'],
        ['code_challenge 格式不對', { code_challenge: 'short' }, 'invalid_request'],
        ['code_challenge_method 是 plain', { code_challenge_method: 'plain' }, 'invalid_request'],
        ['沒帶 code_challenge_method', { code_challenge_method: undefined }, 'invalid_request'],
        ['resource 不是本服務', { resource: 'https://other.example' }, 'invalid_target'],
      ] satisfies [string, Partial<AuthQuery>, string][])('%s → %s', async (_label, overrides, error) => {
        expect(await startError(overrides)).toMatchObject({
          kind: 'redirect',
          redirectUri: REDIRECT_URI,
          state: 'xyz',
          error,
        })
      })

      it('錯誤也帶著原本的 state（沒有 state 就是 undefined）', async () => {
        expect(await startError({ response_type: 'x', state: undefined })).toMatchObject({ state: undefined })
      })

      it('驗證失敗不會留下待核准請求', async () => {
        await startError({ response_type: 'token' })
        expect(await pendingCount()).toBe(0)
      })
    })

    describe(`待核准請求上限（${MAX_PENDING}）`, () => {
      const seed = (n: number, expiresAt: number) => {
        const insert = db.sqlite.prepare('INSERT INTO oauth_pending VALUES (?, ?, ?, NULL, ?, ?)')
        for (let i = 0; i < n; i++) insert.run(`seed-${expiresAt}-${i}`, clientId, REDIRECT_URI, challenge, expiresAt)
      }

      it('滿了就拒絕 → too_many_pending', async () => {
        seed(MAX_PENDING, T0 + 100)
        expect(await startError()).toEqual({ kind: 'fatal', code: 'too_many_pending' })
      })

      it('已過期的先清掉再計算，所以過期的不佔名額', async () => {
        seed(MAX_PENDING, T0 - 1)
        await expect(begin()).resolves.toBeDefined()
        expect(await pendingCount()).toBe(1)
      })
    })
  })

  describe('pendingView', () => {
    it('回傳核准頁要顯示的 client 名稱與 redirect_uri', async () => {
      const id = await begin()
      expect(await pendingView(db, id)).toEqual({ client_name: 'Test client', redirect_uri: REDIRECT_URI })
    })

    it('不存在回 null', async () => {
      expect(await pendingView(db, 'nope')).toBeNull()
    })

    it('超過 PENDING_TTL 就回 null', async () => {
      const id = await begin()
      clock.advance(PENDING_TTL - 1)
      expect(await pendingView(db, id)).not.toBeNull()
      clock.advance(1)
      expect(await pendingView(db, id)).toBeNull()
    })
  })

  describe('decide', () => {
    const approve = (id: string) => decide(db, id, true)
    const deny = (id: string) => decide(db, id, false)

    describe('請求不存在或已過期', () => {
      it('回 gone', async () => {
        expect(await approve('nope')).toEqual({ kind: 'gone' })
        expect(await deny('nope')).toEqual({ kind: 'gone' })
      })

      it('過期後核准也是 gone', async () => {
        const id = await begin()
        clock.advance(PENDING_TTL)
        expect(await approve(id)).toEqual({ kind: 'gone' })
      })
    })

    describe('拒絕', () => {
      it('回 denied 並帶 redirect_uri 與 state', async () => {
        const id = await begin()
        expect(await deny(id)).toEqual({ kind: 'denied', redirectUri: REDIRECT_URI, state: 'xyz' })
      })

      it('沒有 state 時 state 是 undefined', async () => {
        const id = await begin({ state: undefined })
        expect(await deny(id)).toMatchObject({ kind: 'denied', state: undefined })
      })

      it('請求被消耗掉：再按一次是 gone，也不會產生授權碼', async () => {
        const id = await begin()
        await deny(id)
        expect(await deny(id)).toEqual({ kind: 'gone' })
        expect(await approve(id)).toEqual({ kind: 'gone' })
        expect(await codeCount()).toBe(0)
      })

    })

    describe('核准', () => {
      it('回 approved，帶授權碼、redirect_uri 與 state', async () => {
        const id = await begin()
        const d = await approve(id)
        expect(d).toEqual({ kind: 'approved', redirectUri: REDIRECT_URI, state: 'xyz', code: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) })
      })

      it('授權碼只存雜湊（不存明文），並綁定 client、redirect_uri 與 code_challenge', async () => {
        const id = await begin()
        const d = await approve(id)
        if (d.kind !== 'approved') throw new Error('應該核准')

        const row = await db.prepare('SELECT * FROM oauth_codes').first()
        expect(row).toEqual({
          code_hash: await sha256Hex(d.code),
          client_id: clientId,
          redirect_uri: REDIRECT_URI,
          code_challenge: challenge,
          expires_at: T0 + CODE_TTL,
        })
        expect(JSON.stringify(row)).not.toContain(d.code)
      })

      it('請求被消耗掉，同一個請求不能核准第二次', async () => {
        const id = await begin()
        await approve(id)
        expect(await approve(id)).toEqual({ kind: 'gone' })
        expect(await codeCount()).toBe(1)
      })

      it('同時按下兩次核准，只會有一次成功、只發一個授權碼', async () => {
        const id = await begin()
        const results = await Promise.all([approve(id), approve(id)])
        expect(results.map((r) => r.kind).sort()).toEqual(['approved', 'gone'])
        expect(await codeCount()).toBe(1)
      })

      it('順手清掉已過期的授權碼', async () => {
        db.sqlite.prepare("INSERT INTO oauth_codes VALUES ('old', 'c', 'u', 'ch', ?)").run(T0 - 1)
        const id = await begin()
        await approve(id)
        expect(await db.prepare("SELECT COUNT(*) AS n FROM oauth_codes WHERE code_hash = 'old'").first('n')).toBe(0)
      })

      it(`授權碼數量達上限（${MAX_CODES}）時回 gone，不再發新的`, async () => {
        const insert = db.sqlite.prepare('INSERT INTO oauth_codes VALUES (?, ?, ?, ?, ?)')
        for (let i = 0; i < MAX_CODES; i++) insert.run(`h${i}`, 'c', 'u', 'ch', T0 + 100)
        const id = await begin()

        expect(await approve(id)).toEqual({ kind: 'gone' })
        expect(await codeCount()).toBe(MAX_CODES)
      })
    })

    it('記錄 log', async () => {
      await approve(await begin())
      await deny(await begin())
      expect(console.log).toHaveBeenCalledWith('[oauth] 已核准授權')
      expect(console.log).toHaveBeenCalledWith('[oauth] 已拒絕授權')
    })
  })
})
