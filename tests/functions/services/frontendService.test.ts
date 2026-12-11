import { beforeEach, describe, expect, it } from 'vitest'

import * as frontendService from '@functions/services/frontendService'
import { REFRESH_IDLE } from '@functions/utils/constants'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { signIn } from '@tests/helpers/oauthFlow'
import { freezeTime } from '@tests/helpers/time'

describe('frontendService', () => {
  let db: TestDb
  let clock: ReturnType<typeof freezeTime>

  beforeEach(async () => {
    db = await createTestDb()
    clock = freezeTime()
  })

  const lastUsed = async () => (await frontendService.listFrontends(db)).map((f) => f.last_used_at)
  const seconds = () => Math.floor(Date.now() / 1000)

  it('授權了但還沒呼叫過：列出來，沒有使用時間', async () => {
    await signIn(db)
    expect(await lastUsed()).toEqual([null])
  })

  it('OAuth 使用會記下時間，再用一次就更新', async () => {
    const { tokens } = await signIn(db)
    await frontendService.recordOAuthUse(db, tokens.access_token)
    expect(await lastUsed()).toEqual([seconds()])

    clock.advance(60)
    await frontendService.recordOAuthUse(db, tokens.access_token)
    expect(await lastUsed()).toEqual([seconds()])
  })

  it('授權過期的 client 不再列出', async () => {
    await signIn(db)
    clock.advance(REFRESH_IDLE)
    expect(await frontendService.listFrontends(db)).toEqual([])
  })

  it('Service Token 以 Client ID 分辨', async () => {
    await frontendService.recordServiceTokenUse(db, 'abc.access')
    expect(await frontendService.listFrontends(db)).toEqual([
      { id: 'service:abc.access', name: 'Service Token', kind: 'service_token', detail: 'abc.access', last_used_at: seconds() },
    ])
  })

  it('既有資料庫沒有 client_usage：自動補建，其他資料不受影響', async () => {
    const { tokens } = await signIn(db)
    db.sqlite.exec('DROP TABLE client_usage')

    await frontendService.recordOAuthUse(db, tokens.access_token)

    expect(await lastUsed()).toEqual([seconds()])
    expect(await db.prepare('SELECT COUNT(*) AS n FROM oauth_clients').first('n')).toBe(1)
  })
})
