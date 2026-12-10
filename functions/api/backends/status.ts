import * as backendRepository from '../../repositories/backendRepository'
import * as backendStatusService from '../../services/backendStatusService'
import { loadConfig } from '../../utils/config'
import { jsonResponse } from '../../utils/http'
import { route } from '../../utils/route'

/**
 * 首頁用：現在逐一向每個後端確認一次連線狀況。
 * 後端連不上也是正常的「狀況」，一律回 200，由各後端的 state 欄位說明；只有設定有誤才會是 500。
 * 登入檢查由 api/_middleware.ts 負責。
 */
export const onRequest = route({
  GET: async ({ request, env }) => {
    const cfg = loadConfig(env, request)
    const statuses = await backendStatusService.checkBackends(cfg, await backendRepository.listBackends(env.DB))
    return jsonResponse({
      backends: statuses.map((s) => ({
        name: s.name,
        state: s.state,
        enabled: s.enabled,
        latency_ms: s.latencyMs,
        tool_count: s.toolCount,
        host: s.host,
        checked_at: s.checkedAt,
      })),
    })
  },
})
