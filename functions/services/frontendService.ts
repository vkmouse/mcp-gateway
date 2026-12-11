/**
 * 「前端」＝連進 gateway 的那一端：OAuth 的 AI 助理（/mcp）與 Service Token（/api/mcp）。
 */
import * as clientUsageRepository from '../repositories/clientUsageRepository'
import { SERVICE_KEY_PREFIX } from '../repositories/clientUsageRepository'
import { now } from '../utils/constants'
import { sha256Hex } from '../utils/crypto'

export interface Frontend {
  id: string
  name: string
  kind: 'oauth' | 'service_token'
  /** OAuth client 回呼網址的主機，或 Service Token 的 Client ID。用來分辨同名的前端。 */
  detail: string
  /** Unix 秒；null 表示沒有紀錄。 */
  last_used_at: number | null
}

/** 只是統計用，寫失敗不能讓 MCP 請求跟著失敗。 */
async function record(write: () => Promise<void>): Promise<void> {
  try {
    await write()
  } catch (e) {
    console.error('[usage] 無法記錄前端使用時間', e)
  }
}

/** 呼叫前要先驗過 token。 */
export async function recordOAuthUse(db: D1Database, accessToken: string): Promise<void> {
  await record(async () => clientUsageRepository.touchOAuthClientUsage(db, await sha256Hex(accessToken), now()))
}

export async function recordServiceTokenUse(db: D1Database, commonName: string): Promise<void> {
  await record(() => clientUsageRepository.touchClientUsage(db, SERVICE_KEY_PREFIX + commonName, now()))
}

function redirectHost(redirectUris: string): string {
  try {
    const [first] = JSON.parse(redirectUris) as string[]
    return new URL(first ?? '').host
  } catch {
    return ''
  }
}

/** 最近用過的排前面，沒有紀錄的排最後。 */
export async function listFrontends(db: D1Database): Promise<Frontend[]> {
  const [oauth, services] = await Promise.all([
    clientUsageRepository.listOAuthFrontends(db, now()),
    clientUsageRepository.listServiceUsages(db),
  ])
  const frontends: Frontend[] = [
    ...oauth.map((r) => ({
      id: r.client_id,
      name: r.client_name,
      kind: 'oauth' as const,
      detail: redirectHost(r.redirect_uris),
      last_used_at: r.last_used_at,
    })),
    ...services.map((r) => ({
      id: r.client_key,
      name: 'Service Token',
      kind: 'service_token' as const,
      detail: r.client_key.slice(SERVICE_KEY_PREFIX.length),
      last_used_at: r.last_used_at,
    })),
  ]
  return frontends.sort((a, b) => (b.last_used_at ?? 0) - (a.last_used_at ?? 0) || a.name.localeCompare(b.name))
}
