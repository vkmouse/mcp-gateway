import { beforeEach, describe, expect, it } from 'vitest'

import { onRequest as decisionRoute } from '@functions/api/authorize/decision'
import { onRequest as pendingRoute } from '@functions/api/authorize/pending'
import { onRequest as authorizeRoute } from '@functions/authorize'
import { onRequest as mcpRoute } from '@functions/mcp'
import { onRequest as registerRoute } from '@functions/register'
import { onRequest as tokenRoute } from '@functions/token'
import { REUSE_GRACE } from '@functions/utils/constants'
import { callRoute, formPost, ISSUER, jsonPost, makeEnv, url } from '@tests/helpers/context'
import { createTestDb, type TestDb } from '@tests/helpers/fakeD1'
import { makePkce } from '@tests/helpers/oauth'
import { freezeTime } from '@tests/helpers/time'
import { stubBackends, toolsPage } from '@tests/helpers/backendStub'
import { mcpRequest } from '@tests/helpers/mcp'
import { seedBackend } from '@tests/helpers/seed'

/**
 * 從 client 的角度，把整個授權流程走一遍。每一步都是真的路由處理函式，
 * 只有最外面的網路（HTTP 伺服器、後端）被拿掉。
 */
describe('完整的 OAuth 授權流程', () => {
  let db: TestDb
  let clock: ReturnType<typeof freezeTime>
  const env = () => makeEnv(db)
  const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'

  beforeEach(async () => {
    db = await createTestDb()
    clock = freezeTime()
  })

  const register = async () => {
    const res = await callRoute(registerRoute, jsonPost('/register', { redirect_uris: [REDIRECT], client_name: 'Claude' }), env())
    expect(res.status).toBe(201)
    return ((await res.json()) as { client_id: string }).client_id
  }

  /** 走到瀏覽器被導向核准頁，回傳 request_id。 */
  const authorize = async (clientId: string, challenge: string, state = 'st-1') => {
    const q = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state,
      resource: `${ISSUER}/mcp`,
    })
    const res = await callRoute(authorizeRoute, new Request(url(`/authorize?${q}`)), env())
    expect(res.status).toBe(302)
    return new URL(res.headers.get('Location')!).searchParams.get('rid')!
  }

  const decide = (requestId: string, approve: boolean) =>
    callRoute(decisionRoute, jsonPost('/api/authorize/decision', { request_id: requestId, approve }), env())

  const exchange = (fields: Record<string, string>) => callRoute(tokenRoute, formPost('/token', fields), env())
  const mcp = (token: string, method = 'server/discover') =>
    callRoute(mcpRoute, mcpRequest(method, {}, { Authorization: `Bearer ${token}` }), env())

  /** 註冊 → 授權 → 核准 → 換 token。 */
  async function signIn() {
    const clientId = await register()
    const { verifier, challenge } = makePkce()
    const rid = await authorize(clientId, challenge)
    const decision = await decide(rid, true)
    const code = new URL(((await decision.json()) as { redirect: string }).redirect).searchParams.get('code')!
    const res = await exchange({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
      resource: `${ISSUER}/mcp`,
    })
    expect(res.status).toBe(200)
    const tokens = (await res.json()) as { access_token: string; refresh_token: string }
    return { clientId, code, verifier, tokens }
  }

  it('管理者核准後，client 拿到 token 並能呼叫 /mcp', async () => {
    const clientId = await register()
    const { verifier, challenge } = makePkce()
    const rid = await authorize(clientId, challenge)

    // 核准頁先查要顯示什麼
    const view = await callRoute(pendingRoute, new Request(url(`/api/authorize/pending?rid=${rid}`)), env())
    expect(await view.json()).toEqual({ client_name: 'Claude', redirect_uri: REDIRECT })

    // 管理者核准，client 被導回自己的 redirect_uri，帶 code、state、iss
    const decision = await decide(rid, true)
    const back = new URL(((await decision.json()) as { redirect: string }).redirect)
    expect(back.origin + back.pathname).toBe(REDIRECT)
    expect(back.searchParams.get('state')).toBe('st-1')
    expect(back.searchParams.get('iss')).toBe(ISSUER)

    // 用授權碼換 token
    const tokenRes = await exchange({
      grant_type: 'authorization_code',
      client_id: clientId,
      code: back.searchParams.get('code')!,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    })
    const tokens = (await tokenRes.json()) as { access_token: string; token_type: string }
    expect(tokens.token_type).toBe('Bearer')

    // 沒有 token 進不去，有 token 就進得去
    await seedBackend(db, 'github')
    stubBackends(() => toolsPage([{ name: 'echo' }]))
    expect((await callRoute(mcpRoute, mcpRequest('tools/list'), env())).status).toBe(401)

    const res = await mcp(tokens.access_token, 'tools/list')
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ result: { tools: [{ name: 'github__echo' }] } })
  })

  it('管理者拒絕：client 被導回並帶 access_denied，之後拿不到任何 token', async () => {
    const clientId = await register()
    const rid = await authorize(clientId, makePkce().challenge)

    const decision = await decide(rid, false)
    const back = new URL(((await decision.json()) as { redirect: string }).redirect)

    expect(back.searchParams.get('error')).toBe('access_denied')
    expect(back.searchParams.get('state')).toBe('st-1')
    expect(await db.prepare('SELECT COUNT(*) AS n FROM oauth_codes').first('n')).toBe(0)
  })

  it('授權碼只能換一次', async () => {
    const { clientId, code, verifier } = await signIn()
    const again = await exchange({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    })
    expect(again.status).toBe(400)
    expect(await again.json()).toMatchObject({ error: 'invalid_grant' })
  })

  it('攔截到授權碼也沒用：沒有對的 PKCE verifier 換不到 token', async () => {
    const clientId = await register()
    const rid = await authorize(clientId, makePkce().challenge)
    const decision = await decide(rid, true)
    const code = new URL(((await decision.json()) as { redirect: string }).redirect).searchParams.get('code')!

    const res = await exchange({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      redirect_uri: REDIRECT,
      code_verifier: makePkce().verifier,
    })
    expect(res.status).toBe(400)
  })

  it('refresh token 輪替後，新的 access token 可用', async () => {
    const { clientId, tokens } = await signIn()
    clock.advance(3000)

    const res = await exchange({ grant_type: 'refresh_token', client_id: clientId, refresh_token: tokens.refresh_token })
    const next = (await res.json()) as { access_token: string }

    expect((await mcp(next.access_token)).status).toBe(200)
  })

  it('舊的 refresh token 隔一段時間又被拿來用 → 視為被盜，整條授權鏈作廢，/mcp 立刻進不去', async () => {
    const { clientId, tokens } = await signIn()
    const rotated = await exchange({ grant_type: 'refresh_token', client_id: clientId, refresh_token: tokens.refresh_token })
    const next = (await rotated.json()) as { access_token: string; refresh_token: string }
    expect((await mcp(next.access_token)).status).toBe(200)

    clock.advance(REUSE_GRACE + 1)
    const replay = await exchange({ grant_type: 'refresh_token', client_id: clientId, refresh_token: tokens.refresh_token })
    expect(replay.status).toBe(400)

    // 竊取者與正牌 client 手上的 token 都失效
    expect((await mcp(next.access_token)).status).toBe(401)
    expect((await mcp(tokens.access_token)).status).toBe(401)
    const legit = await exchange({ grant_type: 'refresh_token', client_id: clientId, refresh_token: next.refresh_token })
    expect(legit.status).toBe(400)
  })
})
