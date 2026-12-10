# 登入功能調整計畫（2026-12-09）

做法沿用 JaNote：Cloudflare Access（Service Token）換取本服務自己的 cookie。

## 流程

1. 登入頁輸入 Client ID / Secret。
2. `GET /api/auth/login`：Access 在邊緣驗 Service Token，程式再驗 `Cf-Access-Jwt-Assertion`。
3. 發 `access_token`（8 小時）與 `refresh_token`（10 年）兩個 cookie：HttpOnly、Secure、SameSite=Strict、Path=/api。
4. 除了下表另外說明的路徑，`/api/*` 只驗 `access_token`；收到 401 時前端用 `POST /api/auth/refresh` 換新後重試一次。

## 擋哪些路徑

| 路徑 | 保護 |
|---|---|
| 首頁、`/approve` | 前端 `AccessGate`（靜態檔本身是公開的） |
| `/api/authorize/*`、`/api/backends/*` | `access_token` cookie |
| `/api/auth/*` | Cloudflare Access |
| `/api/mcp` | Cloudflare Access（Service Token），不走 OAuth（見下方「/api/mcp」） |
| `/api/initdb` 與其他 `/api/*` | `access_token` cookie（和 JaNote 相同） |
| `/mcp`、`/register`、`/token`、`/authorize`、`/.well-known/*` | 不變 |

登入檢查集中在 `functions/api/_middleware.ts`，以放行名單過濾：`/api/auth/login`、`/api/auth/refresh`、`/api/mcp`
不檢查 cookie（各自驗證），其餘 `/api/*` 一律要 `access_token`。新增 `/api` 路由預設就是「要登入」。
原本的 `functions/api/authorize/_middleware.ts` 已移除。

## /api/mcp（2026-12-09）

給自己在本機呼叫，不是給外部 AI 助理。功能與 `/mcp` 完全相同（同一個 `mcpService`），只有驗證不同：

- 呼叫端帶 Service Token 的 `CF-Access-Client-Id` 與 `CF-Access-Client-Secret` 標頭（標頭名稱用連字號，不是底線）。
- Access 在邊緣驗過才會附上 `Cf-Access-Jwt-Assertion`；`functions/api/mcp.ts` 再驗它的簽章、aud、iss、效期，
  且必須有 `common_name`（只認 Service Token）。**只送 Client ID / Secret 但沒經過 Access（例如直連 `*.pages.dev`）會是 401。**
- 不看 OAuth Bearer token，也不檢查 cookie；401 不帶 `WWW-Authenticate`（沒有 OAuth 可引導）。
- 仍保留 Origin 檢查（沒有 Origin 的本機腳本不受影響）。只收 POST。
- Access 應用程式的路徑要加上 `<gateway 網域>/api/mcp`（與 `/api/auth/*` 同一個應用程式，沿用同一個 `ACCESS_AUD`）。

## initdb 改用登入 cookie 之後

- 呼叫前要先登入：`GET /api/auth/login`（帶 Service Token 標頭）拿到 cookie，再用該 cookie `POST /api/initdb`。
- 本機 `wrangler pages dev` 沒有 Access，login 會是 401。本機初始化可用 `APP_JWT_SECRET` 自簽一個 access_token：

  ```bash
  TOKEN=$(APP_JWT_SECRET=<.dev.vars 裡的值> node -e "import('jose').then(async ({SignJWT}) => console.log(await new SignJWT({type:'access'}).setProtectedHeader({alg:'HS256'}).setSubject('local').setIssuedAt().setExpirationTime('1h').sign(new TextEncoder().encode(process.env.APP_JWT_SECRET))))")
  curl -X POST http://127.0.0.1:11001/api/initdb -H "Cookie: access_token=$TOKEN"
  ```
- 舊版的 `ADMIN_SECRET` 已移除，不需要設定。`admin_throttle` 表與 `adminThrottleRepository` 還留著，但沒有路由使用。

## 和 JaNote 的差異

- 沒有使用者資料，所以不用 `SERVICE_IDENTITY_MAP`：通過 Access 政策的 Service Token 都能登入。
- 前端把 Client ID / Secret 存在 localStorage，每個 `/api/*` 請求都帶上。
- 核准連線時不需要再輸入密碼。

## 檔案

- 新增：`functions/utils/{access,jwt,cookie}.ts`、`functions/api/auth/{login,refresh}.ts`、
  `functions/api/_middleware.ts`、`src/services/auth.ts`、`src/components/AccessGate.vue`
- 修改：`decision.ts`、`oauthAuthorizationService.ts`、`types.ts`、前端核准流程、測試、`.dev.vars.example`
- 套件：`jose`

## 部署順序（先設定，再部署）

1. Zero Trust 建 Access 應用程式，路徑涵蓋 `<gateway 網域>/api/auth/*` 與 `<gateway 網域>/api/mcp`，政策動作 Service Auth，指定 Service Token。
2. Pages 設 D1 binding `DB` 與環境變數：`ACCESS_TEAM_DOMAIN`（含 `https://`）、`ACCESS_AUD`、`APP_JWT_SECRET`、`BACKEND_TOKEN_KEY`（後兩個設為 Secret，至少 32 字元）。
3. 部署程式。新的資料庫要登入後呼叫一次 `/api/initdb`（步驟見 README）。

## 撤銷登入

- 在 Access 撤銷 Service Token：最多 8 小時後失效。
- 更換 `APP_JWT_SECRET`：立刻全部失效。

## 驗證

`npm test`、`npm run build`、本機 `wrangler pages dev` 檢查各路徑狀態碼、瀏覽器看畫面。
本機沒有 Access，真正的登入要部署後實測。
