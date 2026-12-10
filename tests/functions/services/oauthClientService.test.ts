import { beforeEach, describe, expect, it } from 'vitest'

import {
  getClient,
  registerClient,
  registerFromMetadata,
} from '@functions/services/oauthClientService'
import { MAX_CLIENTS } from '@functions/utils/constants'
import { OAuthError } from '@functions/utils/errors'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { REDIRECT_URI } from '@tests/helpers/oauth'
import { freezeTime, T0 } from '@tests/helpers/time'

const CLAUDE = 'https://claude.ai/api/mcp/auth_callback'

/** 直接塞 n 筆 client，created_at 依序為 1..n（c1 最舊）。 */
function seedClients(db: TestDb, n: number) {
  const insert = db.sqlite.prepare('INSERT INTO oauth_clients VALUES (?, ?, ?, ?)')
  for (let i = 1; i <= n; i++) insert.run(`c${i}`, `client ${i}`, '[]', i)
}

/** 讓指定的 client 擁有一枚有效的 refresh token（不可被回收）。 */
function giveActiveRefresh(db: TestDb, clientId: string) {
  db.sqlite
    .prepare('INSERT INTO oauth_refresh_tokens VALUES (?, ?, ?, ?, ?, ?, NULL)')
    .run(`r-${clientId}`, clientId, 'fam', T0, T0 + 1000, T0 + 2000)
}

const count = (db: TestDb) => db.prepare('SELECT COUNT(*) AS n FROM oauth_clients').first<number>('n')

async function expectOAuthError(promise: Promise<unknown>, code: string, status = 400) {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(OAuthError)
  expect(err).toMatchObject({ code, status })
}

describe('oauthClientService', () => {
  let db: TestDb
  beforeEach(async () => {
    db = await createTestDb()
    freezeTime()
  })

  describe('registerClient', () => {
    it('註冊成功：發 UUID 作為 client_id，記下建立時間，之後查得到', async () => {
      const rec = await registerClient(db, [CLAUDE], 'Claude')

      expect(rec.client_id).toMatch(/^[0-9a-f-]{36}$/)
      expect(rec).toMatchObject({ client_name: 'Claude', redirect_uris: [CLAUDE], created_at: T0 })
      expect(await getClient(db, rec.client_id)).toEqual(rec)
    })

    it('每次註冊都是新的 client_id', async () => {
      const a = await registerClient(db, [CLAUDE], undefined)
      const b = await registerClient(db, [CLAUDE], undefined)
      expect(a.client_id).not.toBe(b.client_id)
    })

    describe('redirect_uris', () => {
      it('可註冊 1 到 5 個', async () => {
        await expect(registerClient(db, [CLAUDE], undefined)).resolves.toBeDefined()
        const five = Array.from({ length: 5 }, (_, i) => `http://localhost:${3000 + i}/cb`)
        await expect(registerClient(db, five, undefined)).resolves.toBeDefined()
      })

      it('空陣列要拒絕', async () => {
        await expectOAuthError(registerClient(db, [], undefined), 'invalid_redirect_uri')
      })

      it('超過 5 個要拒絕', async () => {
        const six = Array.from({ length: 6 }, (_, i) => `http://localhost:${3000 + i}/cb`)
        await expectOAuthError(registerClient(db, six, undefined), 'invalid_redirect_uri')
      })

      it('只要有一個不被允許就整個拒絕，且不會寫入', async () => {
        await expectOAuthError(registerClient(db, [CLAUDE, 'https://evil.example/cb'], undefined), 'invalid_redirect_uri')
        expect(await count(db)).toBe(0)
      })

      it('loopback 位址可註冊', async () => {
        await expect(registerClient(db, [REDIRECT_URI], undefined)).resolves.toBeDefined()
      })
    })

    describe('client_name 的整理', () => {
      const nameOf = async (input: string | undefined) => (await registerClient(db, [CLAUDE], input)).client_name

      it('沒有名稱或空白時用預設的 "MCP client"', async () => {
        expect(await nameOf(undefined)).toBe('MCP client')
        expect(await nameOf('')).toBe('MCP client')
        expect(await nameOf('   ')).toBe('MCP client')
      })

      it('去掉控制字元（避免核准頁被換行、跳脫字元搞亂）', async () => {
        expect(await nameOf('My\nApp\u0000\u007f')).toBe('MyApp')
      })

      it('只剩控制字元時也用預設名稱', async () => {
        expect(await nameOf('\n\t')).toBe('MCP client')
      })

      it('最多保留 100 個字元', async () => {
        expect(await nameOf('x'.repeat(150))).toHaveLength(100)
      })

      it('前後空白會去掉', async () => {
        expect(await nameOf('  App  ')).toBe('App')
      })
    })

    describe(`client 數量上限（${MAX_CLIENTS}）`, () => {
      it('還沒滿時不會回收任何 client', async () => {
        seedClients(db, MAX_CLIENTS - 1)
        await registerClient(db, [CLAUDE], undefined)
        expect(await count(db)).toBe(MAX_CLIENTS)
        expect(await getClient(db, 'c1')).not.toBeNull()
      })

      it('滿了就回收最舊且沒有有效 refresh token 的 client，騰出一個位置', async () => {
        seedClients(db, MAX_CLIENTS)
        giveActiveRefresh(db, 'c1') // 最舊的但有有效授權，要保留

        await registerClient(db, [CLAUDE], undefined)

        expect(await count(db)).toBe(MAX_CLIENTS)
        expect(await getClient(db, 'c1')).not.toBeNull()
        expect(await getClient(db, 'c2')).toBeNull()
        expect(await getClient(db, 'c3')).not.toBeNull()
      })

      it('全部都有有效 refresh token、無法回收時回 503 temporarily_unavailable', async () => {
        seedClients(db, MAX_CLIENTS)
        for (let i = 1; i <= MAX_CLIENTS; i++) giveActiveRefresh(db, `c${i}`)

        await expectOAuthError(registerClient(db, [CLAUDE], undefined), 'temporarily_unavailable', 503)
        expect(await count(db)).toBe(MAX_CLIENTS)
      })
    })

    it('記錄 log', async () => {
      const rec = await registerClient(db, [CLAUDE], 'Claude')
      expect(console.log).toHaveBeenCalledWith(`[oauth] 註冊 client：Claude（${rec.client_id}）`)
    })
  })

  describe('getClient', () => {
    const insertRaw = (id: string, redirectUris: string) =>
      db.sqlite.prepare('INSERT INTO oauth_clients VALUES (?, ?, ?, ?)').run(id, 'n', redirectUris, 1)

    it('不存在回 null', async () => {
      expect(await getClient(db, 'nope')).toBeNull()
    })

    it('redirect_uris 資料壞掉（不是 JSON）時當成沒有任何 redirect_uri', async () => {
      insertRaw('bad', 'not json')
      expect((await getClient(db, 'bad'))?.redirect_uris).toEqual([])
    })

    it('redirect_uris 不是陣列時當成沒有任何 redirect_uri', async () => {
      insertRaw('obj', '{"a":1}')
      expect((await getClient(db, 'obj'))?.redirect_uris).toEqual([])
    })

    it('陣列裡混了非字串的元素時，只留下字串', async () => {
      insertRaw('mixed', '["http://localhost/cb", 1, null]')
      expect((await getClient(db, 'mixed'))?.redirect_uris).toEqual(['http://localhost/cb'])
    })
  })

  describe('registerFromMetadata（RFC 7591）', () => {
    it('成功時回傳註冊結果：public client、沒有 secret', async () => {
      const res = await registerFromMetadata(db, { redirect_uris: [CLAUDE], client_name: 'Claude' })

      expect(res).toEqual({
        client_id: expect.any(String),
        client_id_issued_at: T0,
        client_name: 'Claude',
        redirect_uris: [CLAUDE],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      })
      expect(res).not.toHaveProperty('client_secret')
    })

    it('client 要求別的 token_endpoint_auth_method，一律回 none', async () => {
      const res = await registerFromMetadata(db, {
        redirect_uris: [CLAUDE],
        token_endpoint_auth_method: 'client_secret_basic',
      })
      expect(res.token_endpoint_auth_method).toBe('none')
    })

    it.each([null, 'str', 1, [], undefined])('body 不是 JSON 物件（%s）→ invalid_client_metadata', async (body) => {
      await expectOAuthError(registerFromMetadata(db, body), 'invalid_client_metadata')
    })

    it.each([
      ['缺少 redirect_uris', {}],
      ['redirect_uris 不是陣列', { redirect_uris: CLAUDE }],
      ['redirect_uris 含非字串', { redirect_uris: [CLAUDE, 1] }],
    ])('%s → invalid_redirect_uri', async (_label, body) => {
      await expectOAuthError(registerFromMetadata(db, body), 'invalid_redirect_uri')
    })

    it('client_name 不是字串時忽略，用預設名稱', async () => {
      const res = await registerFromMetadata(db, { redirect_uris: [CLAUDE], client_name: 123 })
      expect(res.client_name).toBe('MCP client')
    })

    it('redirect_uri 不被允許時，錯誤會原樣往外丟', async () => {
      await expectOAuthError(
        registerFromMetadata(db, { redirect_uris: ['https://evil.example/cb'] }),
        'invalid_redirect_uri',
      )
    })
  })
})
