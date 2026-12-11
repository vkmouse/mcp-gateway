import { beforeEach, describe, expect, it } from 'vitest'

import { listFrontends } from '@functions/services/oauthClientService'
import { refresh } from '@functions/services/oauthTokenService'
import { REFRESH_IDLE } from '@functions/utils/constants'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { signIn } from '@tests/helpers/oauthFlow'
import { freezeTime } from '@tests/helpers/time'

describe('oauthClientService.listFrontends', () => {
  let db: TestDb
  let clock: ReturnType<typeof freezeTime>

  beforeEach(async () => {
    db = await createTestDb()
    clock = freezeTime()
  })

  const seconds = () => Math.floor(Date.now() / 1000)

  it('換發後時間跟著更新，同一個 client 只列一筆', async () => {
    const { tokens } = await signIn(db)
    const [first] = await listFrontends(db)
    expect(first!.last_issued_at).toBe(seconds())

    clock.advance(60)
    await refresh(db, first!.client_id, tokens.refresh_token)

    expect(await listFrontends(db)).toEqual([{ ...first, last_issued_at: seconds() }])
  })

  it('授權過期的 client 不再列出', async () => {
    await signIn(db)
    clock.advance(REFRESH_IDLE)
    expect(await listFrontends(db)).toEqual([])
  })
})
