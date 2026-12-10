import * as backendRepository from '../repositories/backendRepository'
import type { BackendRow } from '../repositories/backendRepository'
import * as toolCacheRepository from '../repositories/toolCacheRepository'
import { MAX_BACKEND_TOKEN_LENGTH, MAX_BACKEND_URL_LENGTH, now } from '../utils/constants'
import { encryptSecret } from '../utils/crypto'
import { isBackendName, RESERVED_BACKEND_NAMES } from '../utils/namespace'
import { isRecord } from '../utils/validation'

/** 給管理介面看的後端設定。token 只寫不讀：永遠不會從這裡出去。 */
export interface BackendView {
  name: string
  url: string
  enabled: boolean
  created_at: number
  updated_at: number
}

export type SaveResult =
  | { kind: 'ok'; backend: BackendView }
  | { kind: 'invalid'; message: string }
  | { kind: 'exists' }
  | { kind: 'not_found' }

function toView(row: BackendRow): BackendView {
  return {
    name: row.name,
    url: row.url,
    enabled: row.enabled === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

export async function listBackendViews(db: D1Database): Promise<BackendView[]> {
  return (await backendRepository.listBackends(db)).map(toView)
}

type Checked<T> = { ok: true; value: T } | { ok: false; message: string }
const bad = (message: string): { ok: false; message: string } => ({ ok: false, message })

function checkName(v: unknown): Checked<string> {
  if (!isBackendName(v)) return bad('名稱只能用小寫英文、數字與連字號（-），長度 1～32 字元。')
  if (RESERVED_BACKEND_NAMES.includes(v)) return bad(`「${v}」是保留字，請換一個名稱。`)
  return { ok: true, value: v }
}

function checkUrl(v: unknown): Checked<string> {
  if (typeof v !== 'string' || v.trim() === '') return bad('請填寫後端的 MCP 網址。')
  const url = v.trim()
  if (url.length > MAX_BACKEND_URL_LENGTH) return bad('網址太長。')
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return bad('網址格式不正確。')
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return bad('網址必須是 http 或 https。')
  if (u.username !== '' || u.password !== '') return bad('網址不可以帶帳號密碼，請把 token 填在 token 欄位。')
  if (u.hash !== '') return bad('網址不可以帶 #。')
  return { ok: true, value: url }
}

function checkToken(v: unknown): Checked<string> {
  if (typeof v !== 'string' || v.trim() === '') return bad('請填寫呼叫後端用的 token。')
  const token = v.trim()
  if (token.length > MAX_BACKEND_TOKEN_LENGTH) return bad('token 太長。')
  return { ok: true, value: token }
}

function checkEnabled(v: unknown): Checked<boolean> {
  return typeof v === 'boolean' ? { ok: true, value: v } : bad('enabled 必須是 true 或 false。')
}

/** 新增後端。token 以 AES-GCM 加密後才存入 D1。 */
export async function createBackend(db: D1Database, tokenKey: string, input: unknown): Promise<SaveResult> {
  if (!isRecord(input)) return { kind: 'invalid', message: '請求內容不正確。' }
  const name = checkName(input.name)
  if (!name.ok) return { kind: 'invalid', message: name.message }
  const url = checkUrl(input.url)
  if (!url.ok) return { kind: 'invalid', message: url.message }
  const token = checkToken(input.token)
  if (!token.ok) return { kind: 'invalid', message: token.message }
  const enabled = input.enabled === undefined ? ({ ok: true, value: true } as const) : checkEnabled(input.enabled)
  if (!enabled.ok) return { kind: 'invalid', message: enabled.message }

  const t = now()
  const row: BackendRow = {
    name: name.value,
    url: url.value,
    token_enc: await encryptSecret(token.value, tokenKey),
    enabled: enabled.value ? 1 : 0,
    created_at: t,
    updated_at: t,
  }
  // 清掉可能殘留的舊快取（例如刪除當下剛好有一次重抓寫進來），新後端從沒有快取開始
  await toolCacheRepository.deleteToolCache(db, row.name)
  if (!(await backendRepository.insertBackend(db, row))) return { kind: 'exists' }
  return { kind: 'ok', backend: toView(row) }
}

/**
 * 編輯後端（名稱不能改，它同時是命名空間前綴）。沒帶的欄位不變；token 留空或不帶都代表不變更。
 * 編輯後清除該後端的快取，下次 tools/list 自然重抓。
 */
export async function updateBackend(db: D1Database, tokenKey: string, name: string, input: unknown): Promise<SaveResult> {
  if (!isRecord(input)) return { kind: 'invalid', message: '請求內容不正確。' }
  const current = await backendRepository.findBackend(db, name)
  if (!current) return { kind: 'not_found' }

  const next = { ...current }
  if (input.url !== undefined) {
    const url = checkUrl(input.url)
    if (!url.ok) return { kind: 'invalid', message: url.message }
    next.url = url.value
  }
  if (input.token !== undefined && !(typeof input.token === 'string' && input.token.trim() === '')) {
    const token = checkToken(input.token)
    if (!token.ok) return { kind: 'invalid', message: token.message }
    next.token_enc = await encryptSecret(token.value, tokenKey)
  }
  if (input.enabled !== undefined) {
    const enabled = checkEnabled(input.enabled)
    if (!enabled.ok) return { kind: 'invalid', message: enabled.message }
    next.enabled = enabled.value ? 1 : 0
  }
  next.updated_at = now()

  if (!(await backendRepository.updateBackend(db, next))) return { kind: 'not_found' }
  await toolCacheRepository.deleteToolCache(db, name)
  return { kind: 'ok', backend: toView(next) }
}

/** 刪除後端與它的快取；後端不存在回 false。 */
export async function removeBackend(db: D1Database, name: string): Promise<boolean> {
  const removed = await backendRepository.deleteBackend(db, name)
  await toolCacheRepository.deleteToolCache(db, name)
  return removed
}
