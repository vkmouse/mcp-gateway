import { beforeEach, describe, expect, it } from 'vitest'

import {
  adminThrottleTableExists,
  ensureAdminThrottleRow,
  findAdminLockedUntil,
  incrementAdminFails,
  lockAdmin,
  resetAdminFails,
} from '@functions/repositories/adminThrottleRepository'
import { createFakeD1, createTestDb, type TestDb } from '@tests/helpers/fakeD1'

const row = (db: TestDb) => db.prepare('SELECT fails, locked_until FROM admin_throttle').first()

describe('adminThrottleRepository', () => {
  let db: TestDb
  beforeEach(async () => {
    db = await createTestDb()
  })

  describe('adminThrottleTableExists', () => {
    it('資料表已建立為 true', async () => {
      expect(await adminThrottleTableExists(db)).toBe(true)
    })

    it('資料庫還沒初始化為 false', async () => {
      expect(await adminThrottleTableExists(createFakeD1())).toBe(false)
    })
  })

  it('ensureAdminThrottleRow 不會蓋掉既有的計數', async () => {
    await incrementAdminFails(db)
    await ensureAdminThrottleRow(db)
    expect(await row(db)).toEqual({ fails: 1, locked_until: 0 })
  })

  it('ensureAdminThrottleRow 在那一列不見時會補回來', async () => {
    db.sqlite.exec('DELETE FROM admin_throttle')
    await ensureAdminThrottleRow(db)
    expect(await row(db)).toEqual({ fails: 0, locked_until: 0 })
  })

  it('findAdminLockedUntil 回傳鎖定到什麼時候，沒有那一列回 null', async () => {
    expect(await findAdminLockedUntil(db)).toBe(0)
    db.sqlite.exec('DELETE FROM admin_throttle')
    expect(await findAdminLockedUntil(db)).toBeNull()
  })

  it('incrementAdminFails 每次加一並回傳新值', async () => {
    expect(await incrementAdminFails(db)).toBe(1)
    expect(await incrementAdminFails(db)).toBe(2)
    expect(await incrementAdminFails(db)).toBe(3)
  })

  it('incrementAdminFails 沒有那一列回 null', async () => {
    db.sqlite.exec('DELETE FROM admin_throttle')
    expect(await incrementAdminFails(db)).toBeNull()
  })

  it('lockAdmin 設定鎖定時間並把錯誤次數歸零', async () => {
    await incrementAdminFails(db)
    await incrementAdminFails(db)
    await lockAdmin(db, 5000)
    expect(await row(db)).toEqual({ fails: 0, locked_until: 5000 })
  })

  it('resetAdminFails 只把錯誤次數歸零，不動鎖定時間', async () => {
    await incrementAdminFails(db)
    db.sqlite.exec('UPDATE admin_throttle SET locked_until = 77')
    await resetAdminFails(db)
    expect(await row(db)).toEqual({ fails: 0, locked_until: 77 })
  })
})
