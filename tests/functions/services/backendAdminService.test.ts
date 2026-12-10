import { beforeEach, describe, expect, it } from 'vitest'

import * as backendRepository from '@functions/repositories/backendRepository'
import * as toolCacheRepository from '@functions/repositories/toolCacheRepository'
import {
  createBackend,
  listBackendViews,
  removeBackend,
  updateBackend,
} from '@functions/services/backendAdminService'
import { decryptSecret } from '@functions/utils/crypto'
import { BACKEND_TOKEN, BACKEND_TOKEN_KEY } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { backendUrl, seedBackend, seedToolCache } from '@tests/helpers/seed'
import { freezeTime, T0 } from '@tests/helpers/time'

const input = { name: 'github', url: backendUrl('github'), token: BACKEND_TOKEN }

describe('backendAdminService', () => {
  let db: TestDb

  beforeEach(async () => {
    db = await createTestDb()
    freezeTime()
  })

  const create = (value: unknown) => createBackend(db, BACKEND_TOKEN_KEY, value)
  const update = (value: unknown, name = 'github') => updateBackend(db, BACKEND_TOKEN_KEY, name, value)
  const storedToken = async () =>
    decryptSecret((await backendRepository.findBackend(db, 'github'))!.token_enc, BACKEND_TOKEN_KEY)

  it('新增：token 加密儲存，回傳的資料不含 token', async () => {
    const result = await create(input)

    expect(result).toEqual({
      kind: 'ok',
      backend: { name: 'github', url: input.url, enabled: true, created_at: T0, updated_at: T0 },
    })
    expect((await backendRepository.findBackend(db, 'github'))!.token_enc).not.toContain(BACKEND_TOKEN)
    expect(await storedToken()).toBe(BACKEND_TOKEN)
    expect(JSON.stringify(await listBackendViews(db))).not.toContain('token')
  })

  it('新增：名稱重複回 exists', async () => {
    await create(input)
    expect(await create(input)).toEqual({ kind: 'exists' })
  })

  it.each([
    ['不是物件', 'x'],
    ['名稱含大寫', { ...input, name: 'GitHub' }],
    ['名稱含底線', { ...input, name: 'a__b' }],
    ['保留字', { ...input, name: 'status' }],
    ['沒有網址', { ...input, url: ' ' }],
    ['網址格式錯', { ...input, url: 'nope' }],
    ['非 http', { ...input, url: 'ftp://a.example' }],
    ['網址帶帳密', { ...input, url: 'https://u:p@a.example' }],
    ['網址帶 #', { ...input, url: 'https://a.example/#x' }],
    ['網址太長', { ...input, url: `https://a.example/${'a'.repeat(2048)}` }],
    ['沒有 token', { ...input, token: '' }],
    ['token 太長', { ...input, token: 'a'.repeat(513) }],
    ['enabled 不是布林', { ...input, enabled: 'yes' }],
  ])('新增：%s → invalid，不寫入', async (_label, value) => {
    expect((await create(value)).kind).toBe('invalid')
    expect(await listBackendViews(db)).toEqual([])
  })

  it('編輯：token 留空或不帶都不變更，清除該後端的快取', async () => {
    await seedBackend(db, 'github')
    await seedToolCache(db, 'github', [{ name: 'echo' }])

    const result = await update({ url: 'https://other.example/mcp', token: '  ', enabled: false })

    expect(result).toMatchObject({ kind: 'ok', backend: { url: 'https://other.example/mcp', enabled: false } })
    expect(await storedToken()).toBe(BACKEND_TOKEN)
    expect(await toolCacheRepository.findToolCache(db, 'github')).toBeNull()
  })

  it('編輯：帶新 token 就換掉', async () => {
    await seedBackend(db, 'github')
    await update({ token: 'new-token' })
    expect(await storedToken()).toBe('new-token')
  })

  it.each([
    ['不是物件', null],
    ['網址錯', { url: 'nope' }],
    ['token 不是字串', { token: 5 }],
    ['enabled 不是布林', { enabled: 1 }],
  ])('編輯：%s → invalid', async (_label, value) => {
    await seedBackend(db, 'github')
    expect((await update(value)).kind).toBe('invalid')
  })

  it('編輯：後端不存在 → not_found', async () => {
    expect(await update({}, 'nope')).toEqual({ kind: 'not_found' })
  })

  it('刪除：連快取一起清掉；再刪一次回 false', async () => {
    await seedBackend(db, 'github')
    await seedToolCache(db, 'github', [])

    expect(await removeBackend(db, 'github')).toBe(true)
    expect(await toolCacheRepository.findToolCache(db, 'github')).toBeNull()
    expect(await removeBackend(db, 'github')).toBe(false)
  })
})
