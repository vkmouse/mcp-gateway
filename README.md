# mcp-gateway

雲端常駐的 MCP 對外入口：把多個後端 MCP server 聚合成一個網址，部署在 Cloudflare Pages + Functions + D1。

```
AI 助理 ──> mcp-gateway ──> 後端（http MCP server，或 mcp-adapter 的 /mcp/<name>）
```

- 工具名稱加上後端前綴：`<後端名稱>__<工具名稱>`
- 只支援 MCP `2026-07-28`
- 網頁管理介面可新增、編輯、停用、刪除後端，顯示各後端連線狀況與各 AI 助理最後一次換發 token 的時間
  （開啟時抓一次，之後按「更新」才重抓）

## 端點

| 路徑 | 用途 | 驗證 |
|---|---|---|
| `/mcp` | 給 AI 助理的 connector | OAuth（支援動態註冊） |
| `/api/mcp` | 自己的腳本呼叫 | Cloudflare Access Service Token |
| `/` | 管理介面 | Service Token 登入 |

OAuth 的 `redirect_uri` 只允許 claude.ai、claude.com、chatgpt.com、agent.meta.ai 的固定回呼網址，以及本機 loopback
（清單在 `functions/utils/constants.ts`）。

## 部署

1. 建立 Pages 專案與 D1 資料庫。建置指令 `npm run build`，輸出目錄 `dist/client`。
2. 在 Pages 後台設定（Production 與 Preview 各一次）。`wrangler.jsonc` 只用於本機，部署時不會讀。

   | 名稱 | 類型 | 說明 |
   |---|---|---|
   | `DB` | D1 binding | 資料庫 |
   | `BACKEND_TOKEN_KEY` | Secret | 加密後端 token，至少 32 字元。換掉後要重新填每個後端的 token |
   | `APP_JWT_SECRET` | Secret | 登入 cookie 簽章，至少 32 字元 |
   | `ACCESS_TEAM_DOMAIN` | 變數 | 含 `https://` |
   | `ACCESS_AUD` | 變數 | Access 應用程式的 AUD tag |
   | `PUBLIC_URL` | 變數（選填） | 對外網址，當作 OAuth issuer |
   | `TOOLS_CACHE_FRESH_MS` | 變數（選填） | 工具清單快取時間，預設 300000 |
   | `BACKEND_TIMEOUT_MS` | 變數（選填） | 呼叫後端逾時，預設 300000 |

3. Zero Trust 建 Access 應用程式，路徑涵蓋 `<網域>/api/auth/*` 與 `<網域>/api/mcp`，政策動作 Service Auth。
4. 初始化資料庫。

   > `/api/initdb` 會刪掉並重建所有資料表（OAuth 授權、後端設定、快取全部清空）。只在新資料庫上執行。

   ```bash
   curl -c cookies.txt https://<網域>/api/auth/login \
     -H "CF-Access-Client-Id: <id>" -H "CF-Access-Client-Secret: <secret>"
   curl -b cookies.txt -X POST https://<網域>/api/initdb
   rm cookies.txt
   ```

5. 打開 `https://<網域>/`，用 Service Token 登入，新增後端（名稱限 `a-z 0-9 -`，1～32 字元，建立後不能改）。
6. 在 AI 助理的 connector 填 `https://<網域>/mcp`，跳出核准頁時按「核准連線」。

## 本機開發

需要 Node `^22.18.0` 或 `>=24.12.0`。

```bash
npm install
cp .dev.vars.example .dev.vars   # 改掉裡面的機密值
npm run dev:full                 # 網頁 :11000，API :11001
```

本機沒有 Cloudflare Access，所以網頁登入與 `/api/mcp` 會回 401。初始化本機資料庫的方法見
[docs/auth.md](docs/auth.md)。

沒有真正的後端時，可以起假後端（預設 `http://127.0.0.1:8765/mcp`）：

```bash
MOCK_TOKEN=<任意字串> npm run mock-backend
```

## 指令

| 指令 | 用途 |
|---|---|
| `npm test` | 測試 |
| `npm run build` | 型別檢查與建置 |
| `npm run deploy` | 建置後用 wrangler 部署 |

## 文件

- [docs/design.md](docs/design.md)：設計決策
- [docs/auth.md](docs/auth.md)：登入與路徑保護
