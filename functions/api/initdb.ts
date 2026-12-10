import * as databaseService from '../services/databaseService'
import { jsonResponse } from '../utils/http'
import { route } from '../utils/route'

/**
 * POST /api/initdb：建立 D1 資料表。會先刪掉既有的表，OAuth 授權與工具快取全部清空。
 * 和 JaNote 一樣由 api/_middleware.ts 的 access_token cookie 把關，這裡不再另外驗密碼。
 */
export const onRequest = route({
  POST: async ({ env }) => {
    await databaseService.initialize(env.DB)
    return jsonResponse({ message: 'Database initialized successfully' })
  },
})
