# mcp-gateway 設計文件（草稿）

> 狀態：決策完成、已驗證，進入實作。取代舊版 `mcp-hub-gateway`，以「翻寫」方式重新實作，沿用相同技術與寫法架構。

## 1. 定位

雲端常駐的 MCP 對外入口，是整體架構中**唯一負責聚合**的工具。

## 2. 職責

| # | 職責 | 說明 |
|---|---|---|
| 1 | 入口 | 提供 http MCP 入口 |
| 2 | 驗證 | 同時支援 token 與 OAuth DCR |
| 3 | 後端 | http MCP server，或 mcp-adapter 的各個路徑（`/mcp/<name>`） |
| 4 | 工具整合 | 聚合所有後端為一個工具集合，命名空間只在此處理 |
| 5 | 運行環境 | Cloudflare Pages + Functions，隨時在線 |
| 6 | 工具清單快取 | 隨時回應，後端不在線也回錯誤訊息 |
| 7 | 網頁管理介面 | 逐一顯示每個後端的啟動狀態 |

不在職責內：如何連到本地的 mcp-adapter（Cloudflare Tunnel 等由其他工具或人員負責）。

## 3. 與舊版 mcp-hub-gateway 的差異

| 項目 | mcp-hub-gateway（舊） | mcp-gateway（新） |
|---|---|---|
| 後端數量 | 單一上游（`UPSTREAM_URL` + `UPSTREAM_TOKEN`） | 多個後端 |
| 聚合 | 不聚合（由 hub 聚合） | 由 gateway 聚合，處理命名空間 |
| 入口驗證 | `/mcp` OAuth DCR；`/api/mcp` Cloudflare Access Service Token | 相同，沿用 |
| 工具快取 | 單一 `tool_cache` | 每個後端各自快取 |
| 狀態頁 | 單一上游狀態（`/api/upstream/status`） | 每個後端各自狀態 |
| 協定 | client 側同時接 `2026-07-28` 與舊世代 initialize（`2025-11-25`、`2025-06-18`、`2025-03-26`）；往 hub 只講 `2026-07-28` | 全面只講 `2026-07-28`，client 側與後端側皆同，移除舊世代 initialize 相容層 |

## 4. 技術選型（沿用舊版）

- Cloudflare Pages + Pages Functions（`functions/`），D1（binding `DB`）
- 前端：Vue 3 + vue-router + @tanstack/vue-query，Vite 建置，輸出 `dist/client`
- jose（JWT）、TypeScript、vue-tsc
- 測試：vitest（happy-dom、@vue/test-utils），functions 與前端分開的 tsconfig
- 本機開發：`wrangler pages dev`，機密放 `.dev.vars`；正式設定以 Cloudflare 後台為準（`wrangler.jsonc` 不寫 `pages_build_output_dir`）

## 5. 程式結構（沿用 routes / services / repositories / utils 分層）

```
functions/
  mcp.ts                              MCP 入口（POST /mcp），OAuth access token 驗證
  authorize.ts / token.ts / register.ts  OAuth DCR
  .well-known/                        OAuth metadata
  api/
    _middleware.ts                    管理 API 的登入檢查
    auth/login.ts, auth/refresh.ts    管理介面登入
    backends/status.ts                各後端狀態（取代 upstream/status.ts）
    backends/index.ts                 後端 CRUD：GET 列表、POST 新增
    backends/[name].ts                後端 CRUD：PUT 編輯、DELETE 刪除
    mcp.ts                            MCP 入口（POST /api/mcp），Cloudflare Access Service Token 驗證
    initdb.ts
  services/
    mcpService.ts                     JSON-RPC 分派：tools/list、tools/call
    aggregatorService.ts              聚合與命名空間（新增）
    backendService.ts                 呼叫單一後端（取代 upstreamService.ts）
    toolListService.ts                依後端快取工具清單
    backendStatusService.ts           探測各後端（取代 upstreamStatusService.ts）
    oauth*Service.ts、databaseService.ts
  repositories/
    schema.ts、toolCacheRepository.ts（改為依後端分列）、oauth*Repository.ts、adminThrottleRepository.ts
    backendRepository.ts              backends 資料表存取
  utils/
    mcpProtocol.ts、config.ts、jwt.ts、pkce.ts、cookie.ts、http.ts、errors.ts …
src/                                   Vue 管理介面
```

## 6. MCP 請求流程

- `tools/list`：從各後端的快取組出聚合清單，套用命名空間；快取過期的後端並行同步重抓（見 §9）
- `tools/call`：依工具名稱的命名空間找到後端，去掉前綴後轉送
- 後端不在線、逾時、token 被拒：回 `isError: true` 的結果，讓模型看得到原因（沿用舊版 `failureResult` 的做法與中英雙語訊息）

## 7. 驗證

- **OAuth DCR**：沿用舊版的 `/register`、`/authorize`、`/token`、`.well-known/*` 與 D1 資料表
- **token（Cloudflare Access Service Token）**：沿用舊版的 `POST /api/mcp`。client 帶 `CF-Access-Client-Id` / `CF-Access-Client-Secret`，Access 在邊緣驗證後附上 `Cf-Access-Jwt-Assertion`，程式再驗簽章、aud、iss、效期，且只接受 Service Token（有 `common_name`）。token 的發行與撤銷在 Cloudflare Zero Trust 後台處理，gateway 不儲存 token
- **管理介面登入**：沿用 Cloudflare Access Service Token + `APP_JWT_SECRET` cookie

## 8. 資料（D1）

沿用：`oauth_clients`、`oauth_pending`、`oauth_codes`、`oauth_access_tokens`、`oauth_refresh_tokens`、`admin_throttle`。

調整：`tool_cache` 改為每個後端一列（`backend_name`、`tools_json`、`fetched_at`）。

新增：`backends`

| 欄位 | 說明 |
|---|---|
| `name` | 主鍵，也是命名空間前綴；`[a-z0-9-]`、1～32 字元 |
| `url` | 後端 MCP endpoint，例如 `https://adapter.example.com/mcp/github` |
| `token_enc` | 呼叫後端用的 Bearer token，以 AES-GCM 加密後儲存（見 §9） |
| `enabled` | 停用的後端不出現在工具清單、不被探測 |
| `created_at` / `updated_at` | Unix 秒 |

舊版的 `UPSTREAM_URL`、`UPSTREAM_TOKEN` 環境變數移除。

## 9. 已決策

- **協定只保留 `2026-07-28`**：已確認 claude.ai、Claude Desktop 等 client 與後端皆已支援。移除舊版 `LEGACY_VERSIONS` 與 `requestEra` 的分流，`mcpProtocol.ts` 只保留單一版本的標頭驗證。

- **命名空間格式 `<後端名稱>__<工具名稱>`**：例如 `github__create_issue`。`tools/list` 時加上前綴；`tools/call` 時以第一個 `__` 切開，前段找後端、後段原樣轉送。後端名稱限制為 `[a-z0-9-]`、1～32 字元，因此不會含 `__`，切分不會出錯；與 mcp-adapter 的路徑名稱規則一致。

- **入口 token 驗證沿用 Cloudflare Access Service Token**：`/api/mcp` 由 Access 驗證，gateway 不自行發行或儲存入口 token。

- **後端離線時，工具清單照常從快取列出，呼叫時回錯誤**：`tools/list` 不因後端離線而移除其工具，讓 client 看到的清單保持穩定；`tools/call` 遇到離線、逾時或 token 被拒時，回 `isError: true` 的結果說明原因。從未成功取得過工具清單的後端（沒有快取）不會出現在清單中。

- **快取更新沿用舊版邏輯，改為每個後端各自判斷**：快取在 `TOOLS_CACHE_FRESH_MS`（預設 5 分鐘）內直接回；過期時於 `tools/list` 當下同步重抓（最多 10 秒），各後端並行；重抓失敗回舊快取。不另加失敗冷卻與手動重新整理。管理介面編輯或刪除後端時，清除該後端的快取，下次 `tools/list` 自然重抓；新增的後端本來就沒有快取，同樣會在下次重抓。

- **後端 token 加密儲存**：新增 secret `BACKEND_TOKEN_KEY`，以 AES-GCM（WebCrypto）加密後存入 `token_enc`。管理介面只寫不讀，編輯時留空代表不變更。

- **後端設定存在 D1，由管理介面新增、編輯、停用、刪除**：取代舊版單一 `UPSTREAM_URL` / `UPSTREAM_TOKEN` 環境變數。管理介面範圍因此包含後端管理，不只是看狀態。

## 10. 環境變數

| 變數 | 說明 |
|---|---|
| `DB` | D1 binding |
| `ACCESS_TEAM_DOMAIN`、`ACCESS_AUD` | Cloudflare Access 驗證（`/api/mcp` 與管理介面登入） |
| `APP_JWT_SECRET` | 管理介面登入 cookie 簽章（secret） |
| `BACKEND_TOKEN_KEY` | 後端 token 加密金鑰（secret，新增） |
| `PUBLIC_URL` | 選填，OAuth issuer |
| `TOOLS_CACHE_FRESH_MS` | 選填，工具快取新鮮時間，預設 300000 |
| `BACKEND_TIMEOUT_MS` | 選填，呼叫後端逾時，預設 300000（取代舊版 `UPSTREAM_TIMEOUT_MS`） |

移除：`UPSTREAM_URL`、`UPSTREAM_TOKEN`、`UPSTREAM_TIMEOUT_MS`，以及舊版只剩設定檢查用途的 `ADMIN_SECRET`（連同 `adminSecretService`）。

## 11. 驗證紀錄

對照 MCP `2026-07-28` 規格（Streamable HTTP）檢查決策，結果與調整如下：

| 檢查項目 | 結論 |
|---|---|
| 只講 `2026-07-28` | 可行。`/mcp`、`/api/mcp` 只收 POST；GET、DELETE 回 405；`Mcp-Session-Id`、`Last-Event-ID` 忽略。 |
| `server/discover` | gateway 是聚合後的 server，自己回 `DiscoverResult`（`supportedVersions`、`capabilities.tools`）。 |
| 命名空間 | `tools/call` 往後端轉送時，body 的 `params.name` 與 `Mcp-Name` 標頭都要換回原始工具名稱。 |
| `Mcp-Param-*`（`x-mcp-header`） | gateway 對 client 是 server，必須驗證 client 帶來的 `Mcp-Param-*` 與 body 一致；對後端是 client，必須依工具 `inputSchema` 補上 `Mcp-Param-*`。兩者共用同一個「依 schema 從參數取值」的函式，schema 取自工具快取。 |
| 不合法的 `x-mcp-header` | 規格要求 HTTP client 從工具清單排除不合法的工具定義。gateway 寫入快取前先過濾，並記 log。 |
| `tools/list` 分頁 | 後端可能分頁（`nextCursor`）。重抓快取時依序抓完所有頁面（設上限 20 頁）；gateway 對 client 一次回完整清單。 |
| 工具名稱長度 | 加上前綴後可能超過 client 的限制；不另外截斷，名稱由後端與後端名稱長度上限（32）共同約束，記為已知限制。 |
| MRTR（`InputRequiredResult`） | 無狀態，原樣轉送結果；client 重送時同樣依命名空間轉送即可。 |
| `subscriptions/listen` | 不支援，回 404 + `-32601`。 |
| 後端離線時的 `tools/call` | 回 `isError: true` 的結果（沿用舊版雙語訊息）；只有標頭或參數錯誤才回 JSON-RPC error。 |
| 多個後端並行重抓 | 最壞情況 `tools/list` 等待單一後端的重抓上限（10 秒），不會加總。 |

驗證後沒有需要推翻的決策。

## 12. 待確認事項

目前無。
