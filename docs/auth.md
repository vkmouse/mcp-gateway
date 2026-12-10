# 登入與路徑保護

網頁登入用 Cloudflare Access 的 Service Token 換取本服務自己的 cookie。

## 登入流程

1. 登入頁輸入 Client ID / Secret。
2. `GET /api/auth/login`：Access 在邊緣驗 Service Token，程式再驗 `Cf-Access-Jwt-Assertion`。
3. 發 `access_token`（8 小時）與 `refresh_token`（10 年）兩個 cookie：HttpOnly、Secure、SameSite=Strict、Path=/api。
4. 管理 API 只驗 `access_token`；收到 401 時前端用 `POST /api/auth/refresh` 換新後重試一次。

Client ID / Secret 存在瀏覽器的 localStorage，前端每次呼叫 `/api/*` 都會帶上。

## 各路徑的保護

| 路徑 | 保護 |
|---|---|
| 首頁、`/approve` | 前端 `AccessGate`（靜態檔本身是公開的） |
| `/api/auth/*` | Cloudflare Access |
| `/api/mcp` | Cloudflare Access（Service Token），不走 OAuth |
| 其他 `/api/*`（`authorize`、`backends`、`initdb`） | `access_token` cookie |
| `/mcp` | OAuth access token |
| `/register`、`/token`、`/authorize`、`/.well-known/*` | 公開（OAuth 流程） |

cookie 檢查集中在 `functions/api/_middleware.ts`，以放行名單過濾，新增的 `/api` 路由預設就要登入。

## /api/mcp

給自己在本機呼叫，功能與 `/mcp` 相同，只有驗證不同：

- 帶 `CF-Access-Client-Id` 與 `CF-Access-Client-Secret` 標頭。
- 沒經過 Access（例如直連 `*.pages.dev`）一律 401。
- 只收 POST；有帶 `Origin` 時會檢查。

## 本機開發

本機沒有 Access，login 會是 401。初始化本機資料庫可用 `APP_JWT_SECRET` 自簽一個 access_token：

```bash
TOKEN=$(APP_JWT_SECRET=<.dev.vars 裡的值> node -e "import('jose').then(async ({SignJWT}) => console.log(await new SignJWT({type:'access'}).setProtectedHeader({alg:'HS256'}).setSubject('local').setIssuedAt().setExpirationTime('1h').sign(new TextEncoder().encode(process.env.APP_JWT_SECRET))))")
curl -X POST http://127.0.0.1:11001/api/initdb -H "Cookie: access_token=$TOKEN"
```

## 撤銷登入

- 在 Access 撤銷 Service Token：最多 8 小時後失效。
- 更換 `APP_JWT_SECRET`：立刻全部失效。
