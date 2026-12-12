# 管理介面重整計畫

> 狀態：步驟 0–9 已完成並推送；步驟 10 起進行中（看第 4 節的勾選）。照「實作步驟」由上往下做，每完成一步就勾選、在「進度紀錄」記一行、commit 並推送，方便交接。
> 起點：commit `640a409`，`npx vitest run` 57 個檔案、875 個測試全過。
>
> 作業規則（第二輪起）：
> - 每完成一個步驟就 commit 並推送；推送一律用 `env -u GITHUB_TOKEN -u GH_TOKEN git push`。
> - 畫面驗證用 browser 工具（`browser_navigate` / `browser_screenshot` / `browser_snapshot`）實際開頁面截圖，不用 Playwright 腳本。本機沒有 Cloudflare Access，所以用 `scripts/ui-stub.mjs`（步驟 5 新增）提供假資料：`npm run build-only && node scripts/ui-stub.mjs`，開 `http://127.0.0.1:11002`，登入頁隨便填 Client ID / Secret。

## 1. 目標

1. 依 frontend-design 技能重整畫面：修正首頁按鈕與清單沒對齊、「後端／客戶端」兩個清單看起來不一致的問題。
2. 後端內頁要列出工具名稱與說明（目前只知道數量）。
3. 重新設計 Logo（目前只是一行灰色小字 `mcp-gateway`）。
4. 用詞統一：專案裡不再出現「前端 / frontend / AI 助理」，MCP 的使用端一律叫「客戶端 / client」，包含 API 路徑與回應欄位。
5. 移除「資料不會自動更新。」與「更新」按鈕，要看最新資料就重新整理頁面。
6. 複製網址改成整塊可點、有回饋的設計。
7. 改寫所有偏 AI 腔調的說明文字。
8. 首頁的客戶端清單可以**改名**與**解除綁定**（2.7）。

## 2. 已決定的事項

### 2.1 用詞

| 舊 | 新 | 備註 |
|---|---|---|
| 前端、frontend（指 MCP 使用端） | 客戶端、client | 程式識別字一律用 `client` |
| AI 助理 | 客戶端 | 同一個東西，只留一個名詞 |
| 介面文字裡的英文 client | 客戶端 | 例：「請回到 client 重新發起授權」→「請回到客戶端重新發起授權」 |
| 前端（指這個 Vue 網頁） | 管理介面 | 不能改成「客戶端」，否則又和 MCP 客戶端混淆；docs、註解、測試說明都照此改 |
| 後端、backend | 不變 | 使用者沒要求，且無混淆 |
| 雲端入口 | gateway | 連線路徑圖的中間節點 |

例外（保留）：`vite` 輸出路徑 `dist/client`、`QueryClient` / `useQueryClient`（第三方 API）、OAuth 的 `client_id`、`client_name` 欄位。`useBackends.ts` 裡的區域變數 `client`（QueryClient）改名為 `queryClient`，避免讀的人誤會。

完成後要通過的檢查（排除 node_modules、dist、.wrangler、package-lock.json、本檔）：

```
grep -rniE "frontend|前端|AI 助理" --exclude-dir={node_modules,.git,dist,.wrangler} --exclude=package-lock.json --exclude=plan-ui-refresh.md .
```

結果應為空。

### 2.2 API 變更

| 舊 | 新 |
|---|---|
| `GET /api/frontends` → `{ frontends: [...] }` | `GET /api/clients` → `{ clients: [...] }`（每筆欄位不變：`client_id`、`client_name`、`redirect_uri`、`last_issued_at`） |
| （無） | `GET /api/backends/<name>/tools` → 見下 |

`GET /api/backends/<name>/tools`（新增，登入檢查沿用 `_middleware.ts`）：

```jsonc
{
  "tools": [
    { "name": "create_issue", "title": "Create issue", "description": "Create a new issue…" }
    // name 是後端原始名稱，不含前綴；title、description 沒有就省略
  ],
  "fetched_at": 1796644800,   // 這份清單向後端取得的時間（Unix 秒）；從沒取得過為 null
  "stale": false              // 這次重抓失敗、回的是舊快取時為 true
}
```

- 404：後端不存在。
- 取得方式：在 `toolListService.ts` 新增 `getToolsForBackend(cfg, db, backend)`，重用 `resolveOne` 的規則（快取新鮮直接用；過期就重抓並寫回快取；失敗回舊快取並標 `stale`；從沒抓過且抓不到回 `tools: []`、`fetched_at: null`）。`resolveOne` 需多回傳 `fetchedAt` 與是否 stale，`getBackendTools` 的行為不變。
- 停用的後端：仍回快取內容（讓人看得到它有哪些工具），畫面另外標示「已停用」。
- 檔案：`functions/api/backends/[name]/tools.ts`。Pages Functions 允許 `[name].ts` 與 `[name]/` 資料夾並存，實作時用 `wrangler pages dev` 實際打一次確認路由沒有互相覆蓋。
- 不放進 `/api/backends/status`：狀態檢查只抓第一頁、5 秒逾時，用途不同。

### 2.3 移除手動更新

- 刪除首頁的「資料不會自動更新。」與「更新」按鈕、`update()`、`updating`、`AppIcon` 的 `refresh` 圖示。
- `useBackendList` 移除 `reloadList`（錯誤列的「重試」按鈕改成文字提示「重新整理頁面再試一次」）、`listFetching`、`refresh`；`useClientList` 移除 `fetching`、`refresh`。
- `manualQuery.ts` 改名為 `queryDefaults.ts`，常數 `MANUAL_QUERY` 改為 `LOAD_ONCE`，註解改成「載入頁面時抓一次；之後只有自己改了設定才重抓。要看最新狀況請重新整理頁面。」設定值不變。
- 自己新增、編輯、停用、刪除後端之後仍然自動重查（`useBackendActions.reload` 保留），否則畫面會顯示改之前的資料。

### 2.4 視覺方向

主題：這是一個「把多個後端接到同一個網址」的轉接站。可以拿來發揮的元素是**接線**：一個進線點分岔到多條線。Logo 與狀態記號共用同一套語言：實心圓＝接通，空心圓＝沒接通（沿用現有 `StatusMark` 的規則）。

色票（CSP 不允許外部資源，維持系統字型；色票換掉目前的通用藍）：

| Token | 淺色 | 深色 | 用途 |
|---|---|---|---|
| `--bg` | `#F2F4F5` | `#10181D` | 頁面底色 |
| `--card` | `#FFFFFF` | `#18232A` | 卡片 |
| `--ink` | `#172026` | `#E6EEF0` | 主要文字 |
| `--muted` | `#51606B` | `#9AABB3` | 次要文字 |
| `--line` | `#D6DDE1` | `#2A3940` | 分隔線 |
| `--accent` | `#0B6E69` | `#5FD3C7` | 主色（深青綠，代表「接通」） |
| `--on-accent` | `#FFFFFF` | `#062B29` | 主色上的文字 |
| `--warn`、`--bad` | 沿用現值 | 沿用現值 | |

字體：沿用系統字型堆疊。字級：h1 `1.5rem`/600、h2 `1rem`/650、內文 `1rem`、說明 `0.875rem`。等寬字只用在真的是程式識別字的地方（網址、主機、工具名稱），不拿來當裝飾標籤。

避免（frontend-design 列出的通用預設）：全大寫小標、`A · B · C` 中點串接、按鈕文字後加 `→`、每張卡片都同樣的陰影。卡片維持無陰影、1px 邊線。

動態：只回應使用者的操作（複製時的回饋、對話框開啟），不加進場動畫；尊重 `prefers-reduced-motion`。

### 2.5 Logo

圖形：左邊一個實心圓（gateway 的網址），一條線出來後分成三條，各接到一個空心圓（後端）。意思是「一個網址，分到多個後端」，並和狀態記號同一套語言。

```svg
<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="6" cy="16" r="3.5" fill="currentColor" stroke="none" />
  <path d="M9.5 16H14" />
  <path d="M14 16C19 16 19 7 23 7" />
  <path d="M14 16H23" />
  <path d="M14 16C19 16 19 25 23 25" />
  <circle cx="26" cy="7" r="3" />
  <circle cx="26" cy="16" r="3" />
  <circle cx="26" cy="25" r="3" />
</svg>
```

- 新元件 `src/components/BrandMark.vue`：圖形 28px、顏色 `--accent`；旁邊字標 `mcp-gateway`，`1.0625rem`、600、`letter-spacing: -0.01em`、顏色 `--ink`（不再是灰色）。整組是回首頁的連結。
- 新增 `public/favicon.svg`（同圖形，色碼寫死 `#0B6E69`，加 `@media (prefers-color-scheme: dark)` 換 `#5FD3C7`），`index.html` 先放 `<link rel="icon" href="/favicon.svg" type="image/svg+xml">`，保留 `favicon.ico` 當備援。
- 實作時截圖檢查 16px（分頁）與 28px 兩種大小；16px 若糊掉，favicon 版拿掉中間那條線與三個空心圓的描邊改實心。

### 2.6 版面

#### 對齊規則（修正「按鈕、清單沒對齊」）

目前的問題（看程式推得出來的）：

- 後端列有「狀態圓點＋右箭頭」，客戶端列兩者都沒有，兩張清單的文字欄位左右都對不齊。
- 後端列右側是「狀態在上、工具數在下」，客戶端列是「說明在上、時間在下」，順序相反。
- 「後端」標題列的 `h2`（baseline 對齊）和 48px 高的「新增後端」按鈕垂直位置不一致。
- 工具列（說明文字＋更新按鈕）夾在網址與清單之間，打斷了版面。
- 返回連結用負 margin，左緣和內容沒對齊。

改法：

- `.row` 改成 CSS grid：`grid-template-columns: 1.25rem minmax(0, 1fr) auto 1.25rem`。**每一種列**（後端、客戶端、空狀態、錯誤、骨架）都佔滿四格，沒有東西的格子放空的 `<span>`，兩張清單的文字左緣、右緣就會一致。
- 客戶端列的第一格放 `AppIcon name="client"`（新增圖示：一個視窗外框，muted 色），第四格放右箭頭（整列可點，開啟 2.7 的設定對話框），和後端列同一個結構。
- 右側一律「主要資訊在上（`.row-label`），補充在下（`.row-meta`）」。客戶端列：上＝時間，下＝「最後換發」。
- 時間改短格式：今天顯示「今天 14:02」，今年顯示「12/11 14:02」，其他顯示「2025/12/11」。放在 `utils/backendMessages.ts`，改名為 `utils/format.ts`（狀態文字另留在 `backendMessages.ts`）。
- `.group-head` 用 `align-items: center`；「新增後端」改成次要尺寸 `.button-compact`（高 40px、左右 1rem），h2 的 line-height 設成 40px，兩者中線對齊。
- 返回連結拿掉負 margin，改成內容第一行，左緣與標題對齊。
- 區塊間距統一：頁面區塊之間 `2rem`，區塊內標題與卡片 `0.75rem`，卡片內 `1rem`。

#### 首頁

```
[logo] mcp-gateway

┌────────────────────────────────────────────┐
│ 連線網址                              [⧉]  │  ← 整塊是一個 <button>
│ https://gw.example.com/mcp                 │  ← 等寬、1.125rem
│ 在客戶端新增 connector 時填入這個網址。       │  ← 點下去後換成「已複製」
└────────────────────────────────────────────┘

後端   2 / 3 已連線                  [新增後端]
┌────────────────────────────────────────────┐
│ ●  github            已連線            ›   │
│    adapter.example.com     12 個工具       │
├────────────────────────────────────────────┤
│ ○  browser           離線              ›   │
└────────────────────────────────────────────┘
狀態檢查於 14:02:11

客戶端
┌────────────────────────────────────────────┐
│ ▢  Claude            今天 14:02         ›  │  ← 整列可點，開啟「客戶端設定」
│    claude.ai         最後換發              │
└────────────────────────────────────────────┘
換發 token 的時間，可以用來推估最近一次使用。
```

- 首頁不再放連線路徑圖（`ConnectionPath`）：它和「2 / 3 已連線」重複。元件保留給核准頁用。
- 首頁的 `h1` 用視覺隱藏的「總覽」（`.visually-hidden`），畫面上的第一個標題是連線網址區塊。

#### 連線網址（取代 `CopyField`，新元件 `EndpointCopy.vue`）

- 整塊是一個 `<button type="button">`，`aria-label="複製連線網址：<網址>"`。
- 平常：右上角複製圖示；hover / focus 時背景換成 `--hover`、邊框換成 `--accent`、說明行換成「點一下複製」。
- 點下去：圖示換成打勾、說明行換成「已複製」，邊框保持主色 1.6 秒後恢復（`aria-live="polite"` 的那一行負責唸出）。
- 複製失敗（例如非 https 或權限被拒）：用 `Selection` 選取網址文字，說明行換成「請按 Ctrl+C（Mac 為 ⌘C）複製」，`role="alert"`。
- 說明行固定一行高度，切換時版面不動。
- 動態只用顏色過渡 120ms，`prefers-reduced-motion: reduce` 時不過渡。

#### 後端內頁

```
‹ 總覽

github
https://adapter.example.com/mcp/github        ← 等寬、muted

┌────────────────────────────────────────────┐
│ ● 已連線                       [停用後端]   │
│ 回應 42 ms                                 │
│ 檢查於 14:02:11                            │
└────────────────────────────────────────────┘

工具  12
┌────────────────────────────────────────────┐
│ github__create_issue                       │  ← 前綴 muted，原名 ink，等寬
│ Create a new issue in a repository.        │  ← 說明最多兩行，超過省略
├────────────────────────────────────────────┤
│ …                                          │
└────────────────────────────────────────────┘
清單取得於 14:00

連線設定（表單）

刪除這個後端                          [刪除後端]
```

- 工具清單狀態：載入中（三列骨架）、錯誤（錯誤文字）、空（「這個後端目前沒有提供工具。」）、從沒取得過（「還沒有取得工具清單。後端連線正常後，重新整理此頁即可看到。」）、`stale`（清單下方加一行 warn 色：「無法連到後端，顯示的是 14:00 取得的清單。」）、停用（清單上方一行 muted：「已停用，客戶端看不到這些工具。」）。
- 工具名稱前綴直接顯示在名稱上（`github__` 用 muted 色），取代原本「工具名稱會以 xxx__ 開頭」那句說明。
- 工具超過 12 個時，清單上方出現篩選輸入框（依名稱與說明過濾），12 個以內不顯示。
- 新 composable：`useBackendTools(name)`，查詢鍵 `['backend-tools', name]`，同樣只載入一次；編輯或刪除後端後一併 reset。
- 停用 / 啟用按鈕文字改成「停用後端」「啟用後端」。

### 2.7 客戶端管理（改名、解除綁定）

#### 解除綁定的語意

使用者原本的想法是「只把 refresh token 拿掉，下次 refresh 就不能用了」。這樣不夠，原因與決定如下：

| 問題 | 只刪 refresh token | 本計畫的做法 |
|---|---|---|
| 已發出的 access token（效期 `ACCESS_TTL` = 1 小時） | 仍然有效，客戶端最多還能再用 1 小時，使用者按了「解除綁定」卻沒有馬上斷 | 一併刪除，**立即失效** |
| 一個客戶端有多條授權鏈（family）：重複授權、多裝置 | 只刪最新那條會留下舊的 | 刪掉該 `client_id` 底下**所有** family |
| 還沒用掉的授權碼、待核准的授權請求 | 解除後仍可能被換成新 token | 一併刪除 |
| `oauth_clients` 那一列要不要刪 | — | **保留**。客戶端想再用，必須走一次授權並由使用者在核准頁按同意；若刪掉，客戶端手上的 `client_id` 變成「未知」，行為取決於各客戶端有沒有照規格重新註冊，不可靠。保留還能讓改過的名稱不會消失 |

解除綁定後，客戶端不再出現在清單（清單只列有有效 refresh token 的客戶端），要再連線就重新授權，之後會重新出現在清單。

不新增資料表、不改 schema。

#### API

| 方法與路徑 | 內容 | 回應 |
|---|---|---|
| `PUT /api/clients/<client_id>` | `{ "client_name": "..." }` | 200 `{ client: { client_id, client_name, redirect_uri, last_issued_at } }`；400 名稱不合法（空白、超過 `MAX_CLIENT_NAME_LENGTH`，訊息為中文）；404 不存在 |
| `DELETE /api/clients/<client_id>` | 無 | 200 `{ "status": "unbound" }`；404 不存在 |

- 兩個都要登入（沿用 `_middleware.ts`）、同源檢查、PUT 用 `readAdminJson`，與後端管理一致。
- 名稱清理規則與註冊（`registerClient`）相同：去掉控制字元、前後空白；但**超過長度不截斷，直接回 400**，避免使用者以為存了完整名稱。
- 檔案：`functions/api/clients/[id].ts`；service `renameClient`、`unbindClient`（`oauthClientService.ts`）；repository 新增 `updateOAuthClientName`（`UPDATE … RETURNING`）、`buildDeleteOAuthAccessTokensByClientStatement`（`WHERE family IN (SELECT family FROM oauth_refresh_tokens WHERE client_id = ?)`）、`buildDeleteOAuthRefreshTokensByClientStatement`、`buildDeleteOAuthCodesByClientStatement`、`buildDeleteOAuthPendingByClientStatement`；解除綁定把這四條放進同一個 `db.batch()`，**access token 那條要排在 refresh token 之前**（它要靠 refresh token 表找 family）。
- 清單的 `last_issued_at` 在改名後不變。

#### 介面

- 客戶端列是整列的 `<button>`（取代 `<div>`），點下去開 `ClientDialog.vue`（原生 `<dialog>`，沿用 `ConfirmDialog` 的開關與 Esc 規則）。
- 對話框內容：標題「客戶端設定」；一個「名稱」欄位（預設帶目前名稱，`maxlength` 與伺服器相同，說明「顯示在這個頁面與授權核准頁。」）；唯讀的一行「來源 claude.ai · 最後換發 今天 14:02」；按鈕「儲存」「取消」；分隔線下方是「解除綁定」區塊（說明＋按鈕），和後端內頁的刪除區同一種樣式。
- 名稱沒改或空白時「儲存」停用。儲存成功關閉對話框，清單重查。失敗訊息顯示在按鈕上方，對話框不關。
- 按「解除綁定」開 `ConfirmDialog`（疊在上面）：標題「解除「x」的綁定？」，內文見第 3 節。成功後兩個對話框都關閉，清單重查，該列消失。
- 查詢：`useClientActions()`（`rename`、`unbind` 兩個 mutation），成功後 `refetchQueries(['clients'])`。

## 3. 文案

| 位置 | 舊 | 新 |
|---|---|---|
| 首頁標題 | 一個網址，連到所有工具 | （移除，改為隱藏的 h1「總覽」） |
| 首頁說明 | 把下面的網址填進 connector 即可。 | 連線網址區塊標題「連線網址」，說明「在客戶端新增 connector 時填入這個網址。」 |
| 複製按鈕 | 複製網址 / 已複製 / 無法複製，請手動選取。 | （見 2.6：點一下複製 / 已複製 / 請按 Ctrl+C 複製） |
| 工具列 | 資料不會自動更新。 + 更新 | （移除） |
| 後端空狀態 | 還沒有後端。新增一個，AI 助理才有工具可用。 | 還沒有後端。新增後，它的工具會出現在客戶端。 |
| 後端狀態列 | 上次檢查 14:02:11 / 正在檢查連線狀況… | 狀態檢查於 14:02:11 / 檢查連線中… |
| 客戶端標題 | 前端 | 客戶端 |
| 客戶端空狀態 | 還沒有前端連進來。 | 還沒有客戶端完成授權。在客戶端新增 connector 並核准後，會出現在這裡。 |
| 客戶端說明 | 時間是客戶端最後一次換發 token 的時間，只能大概看出何時用過。 | 換發 token 的時間，可以用來推估最近一次使用。 |
| 讀取失敗 | 無法讀取前端清單（500） | 無法讀取客戶端清單（500） |
| 返回連結 | 所有後端 | 總覽 |
| 後端內頁說明 | AI 助理看到的工具名稱會以 `x__` 開頭。 | （移除，改顯示後端網址；前綴改在工具名稱上呈現） |
| 狀態卡 | 回應 42 ms，3 個工具。 | 回應 42 ms（工具數移到工具區塊標題） |
| 刪除區 | 刪除後端 / 刪除後，它的工具會從清單移除，無法復原。 | 刪除這個後端 / 客戶端將無法再使用它的工具，網址與 token 也會一併刪除。 |
| 刪除對話框 | 刪除「x」？ / 它的工具會立刻從清單移除，這個動作無法復原。 | 刪除「x」？ / x 的工具會立即從客戶端消失。之後要再使用，必須重新新增並填入 token。 |
| 新增頁說明 | 加入後，它的工具會出現在同一個 MCP 網址下。 | 填入後端的 MCP 網址與 token。新增後會回到總覽並檢查連線。 |
| 名稱欄說明 | 小寫英文、數字與 -。工具名稱會加上「名稱__」前綴，之後不能改。 | 小寫英文、數字與連字號，最多 32 字。會成為工具名稱的前綴，建立後不能修改。 |
| 網址欄說明 | 要指到後端的 MCP endpoint。 | placeholder `https://adapter.example.com/mcp/github`；說明「後端的 MCP endpoint 完整網址。」 |
| Token 欄說明（編輯） | 留空代表不變更。 | 不修改請留空。 |
| 狀態：offline | 連不到這個後端。請確認它和中間的 Tunnel 都在執行。 | 無法連線。請確認後端與 Tunnel 都在執行。 |
| 狀態：timeout | 後端沒有在時間內回應，請稍後再試。 | 5 秒內沒有回應。後端可能正忙，請稍後重新整理。 |
| 狀態：auth | 後端拒絕了 token。請編輯並填入正確的 token。 | Token 被拒絕。請在下方連線設定填入新的 token。 |
| 狀態：bad_response | 後端回了無法辨識的內容。請確認網址指到它的 MCP endpoint。 | 回應不是 MCP 格式。請確認網址指向後端的 MCP endpoint。 |
| 狀態：token_error | 加密金鑰可能換過了。請編輯並重新填入 token。 | 無法解密已儲存的 token，加密金鑰可能已更換。請重新填入 token。 |
| 狀態：disabled | 它的工具不會出現在清單中。 | 客戶端看不到它的工具。 |
| 核准頁 | 只核准你自己剛剛發起的連線。 | 如果這不是你剛才在客戶端發起的連線，請按拒絕。 |
| 核准頁 | 缺少授權請求編號，請從 client 發起連線。 | 缺少授權請求編號，請從客戶端重新連線。 |
| 核准頁 | …請回到 client 重新發起授權。 | …請回到客戶端重新授權。 |
| `approveMessages.ts` | 找不到這個 client…／client 提供的 redirect_uri… | 找不到這個客戶端…／客戶端提供的 redirect_uri… |
| 連線路徑圖 | AI 助理 → 雲端入口 → 後端工具 | 客戶端 → gateway → 後端 |
| 登入頁 | 輸入 Cloudflare Access 的 Service Token。 | 使用 Cloudflare Access 的 Service Token 登入。 |
| 客戶端對話框標題 | （新增） | 客戶端設定 |
| 名稱欄說明 | （新增） | 顯示在這個頁面與授權核准頁。 |
| 解除綁定區 | （新增） | 標題「解除綁定」／說明「客戶端會立即失去連線，要再使用必須重新授權。」 |
| 解除綁定確認 | （新增） | 解除「x」的綁定？ / x 的授權會立即失效，它無法再使用任何工具。要再使用時，必須在客戶端重新授權，並在核准頁按同意。 |
| 名稱不合法 | （新增） | 名稱不能是空的。／名稱最多 100 個字。 |

原則：說明只講「會發生什麼／要做什麼」，不用「即可」「只要」「一個…連到所有…」這類宣傳句；錯誤訊息說明原因與下一步。

## 4. 實作步驟

每一步結束都跑 `npx vitest run` 與 `npm run type-check`，全過再進下一步。

- [x] **0. 準備**：安裝截圖工具（`npx playwright install chromium`，若網路不允許就跳過，改由使用者截圖），用 `npm run dev:full` 加 `npm run mock-backend` 截下首頁、後端內頁、新增頁、核准頁的現況，存到 `/tmp/ui-before/`（不進版控）。
- [x] **1. 後端改名**：`functions/api/frontends/` → `functions/api/clients/`（回應鍵 `clients`）；`listFrontends` → `listClients`；`tests/functions/services/oauthFrontends.test.ts` → `oauthClients.test.ts`；`functions/` 裡「前端」「AI 助理」的註解依 2.1 改寫。
- [x] **2. 管理介面改名**：`Frontend` 型別 → `Client`；`fetchFrontends` → `fetchClients`；`useFrontends.ts` → `useClients.ts`（`useClientList`）；`FrontendRow.vue` → `ClientRow.vue`；測試 `FRONTEND` → `CLIENT`、`/api/frontends` → `/api/clients`；`useBackends.ts` 的 `client` → `queryClient`；介面文字裡的 `client` 與「AI 助理」改「客戶端」。
- [x] **3. 移除手動更新**：依 2.3。改寫 `HomeView.test.ts` 的「只有按更新才重抓」為「載入後不會自動重抓（過了很久、回到分頁、重新連線、換頁回來）」，並刪掉按更新的部分。
- [x] **4. 工具清單 API**：依 2.2，含 service、route、測試（新鮮快取、過期重抓成功、重抓失敗回 stale、從沒抓過、後端不存在 404、停用仍回快取）。
- [x] **5. 色票、Logo、favicon、驗證用假資料伺服器**：依 2.4、2.5 改 `style.css` 的 token、新增 `BrandMark.vue`、`favicon.svg`，更新 `App.vue` 與 `App.test.ts`；新增 `scripts/ui-stub.mjs`（只靠 Node 內建模組：提供 `dist/client` 靜態檔，並用假資料回應 `/api/auth/login`、`/api/backends`、`/api/backends/status`、`/api/backends/<name>/tools`、`/api/clients`，PUT / DELETE 會真的改記憶體裡的資料，埠 11002）。用 browser 工具截圖確認。
- [x] **6. 清單與首頁版面**：依 2.6 改 `.row` grid、客戶端列、`.group-head`、返回連結；新增 `EndpointCopy.vue` 取代 `CopyField.vue`（刪除舊檔）；首頁移除 `ConnectionPath`；新增 `.visually-hidden`、`.button-compact`、`AppIcon` 的 `client`、`copy`、`check` 圖示。
- [x] **7. 客戶端 API（改名、解除綁定）**：依 2.7 的 API 與語意，含 repository、service、route 與測試（改名成功／空白／過長／不存在；解除綁定後 access token 立即不能用、refresh 不能換、授權碼與待核准請求被清掉、保留 `oauth_clients`、不影響其他客戶端、可重新授權；同源檢查；未登入 401）。
- [x] **8. 客戶端管理介面**：依 2.7 的介面，`ClientDialog.vue`、`useClientActions`、`api.ts` 的 `renameClient` / `unbindClient`、`ClientRow` 改成按鈕；`HomeView.test.ts` 加案例（開對話框、改名、沒改不能存、失敗訊息、解除綁定確認與取消、成功後該列消失、Esc 關閉）。用 browser 工具實際操作並截圖。
- [x] **9. 後端內頁工具區塊**：`useBackendTools`、工具清單各狀態、篩選框；新增 `tests/src/views/BackendView.test.ts` 的對應案例（列出帶前綴的名稱、說明、空／未取得／stale／停用）。
- [ ] **10. 文案**：依第 3 節逐項替換，同步改測試裡比對的字串。
- [ ] **11. 文件**：`docs/design.md`（§3、§4 檔案表、§7 客戶端清單說明、API 表）、`docs/auth.md`、`README.md` 依 2.1 改寫，並加入 `GET /api/backends/<name>/tools`、`GET /api/clients`、`PUT` / `DELETE /api/clients/<client_id>`，以及解除綁定的語意（2.7）。
- [ ] **12. 收尾驗證**：
  - 2.1 的 grep 結果為空。
  - `npm run build`、`npx vitest run` 全過。
  - 用 browser 工具截圖：淺色、深色（用 `browser_navigate` 開頁後以系統設定切換，若工具無法切換就在報告註明）、寬 375px 三種；鍵盤 Tab 走一次，焦點環都看得到；兩張清單的文字左右緣對齊；客戶端對話框與解除綁定確認都截一張。
  - 重新讀一次 frontend-design 的「Restraint and self-critique」，拿掉一個不必要的裝飾。

## 5. 不在範圍內

- 不改 MCP 協定、OAuth 授權流程、後端管理的行為（客戶端的改名與解除綁定是新增的管理操作，不改流程本身）。
- 不加自動輪詢或即時更新。
- 不改「後端」這個名詞。

## 6. 進度紀錄

| 日期 | 步驟 | 說明 | commit |
|---|---|---|---|
| 2026-12-11 | 計畫 | 寫好本計畫，尚未改程式 | 0cfba64 |
| 2026-12-11 | 0 | Playwright 1.49.1 裝在 /tmp/shot（chromium 手動下載解壓、`sudo playwright install-deps`）；截圖腳本 /tmp/shot/shot.mjs 用假 cookie 與攔截 /api/auth/login 繞過登入，/api/clients 用假資料；現況截圖在 /tmp/ui-before/ | — |
| 2026-12-11 | 1 | /api/frontends → /api/clients | 943fd16 |
| 2026-12-11 | 2 | 管理介面改名，介面文字 client、AI 助理 → 客戶端 | 8d00985 |
| 2026-12-11 | 3 | 移除更新按鈕；manualQuery → queryDefaults（LOAD_ONCE）；清單讀取失敗改提示重新整理 | adddc4b |
| 2026-12-11 | 4 | GET /api/backends/<name>/tools；wrangler pages dev 實測路由與 [name].ts 不衝突 | e208b08 |
| 2026-12-11 | 計畫（第二輪） | 新增 2.7 客戶端改名與解除綁定、作業規則（每步推送、browser 工具驗證）、步驟重新編號 5–12 | 70abac6 |
| 2026-12-11 | 5 | 色票換成深青綠；`BrandMark.vue`（節點加大到 r=3，16px 下空心圓仍看得出來，計畫 2.5 的圖形同步更新）、`favicon.svg`；`scripts/ui-stub.mjs` 用 browser 工具截圖確認 | 9957444 |
| 2026-12-11 | 6 | 清單四欄 grid、`EndpointCopy.vue`、首頁移除連線路徑圖、短時間格式 `utils/format.ts`；browser 工具確認對齊與複製回饋（「已複製」1.6 秒後恢復，截圖要緊接著點擊）。首頁相關文案已先改，步驟 10 剩其他頁面 | 44b38b3 |
| 2026-12-11 | 7 | `PUT` / `DELETE /api/clients/<client_id>`。改名只接受清單上（授權仍有效）的客戶端，其餘 404；解除綁定以註冊資料是否存在判斷，重複呼叫回 200。已知邊界：解除的瞬間若剛好有一個換發請求進行到一半，仍可能寫入新 token（毫秒級，再按一次即可） | ff7f739 |
| 2026-12-11 | 8 | `ClientDialog.vue`（改名、解除綁定確認）、`useClientActions`、`useModalDialog`（兩個對話框共用開關與 Esc 規則）、`ClientRow` 改成按鈕；`HomeView.test.ts` 補案例。交接時補記：browser 工具截圖是否做過沒有紀錄，留到步驟 12 一併確認 | 8f7b442 |
| 2026-12-12 | 9 | `BackendTools.vue`、`useBackendTools`、`fetchBackendTools`。提前改了和工具區塊直接相關的字：狀態卡「回應 42 ms」、內頁改顯示後端網址、按鈕「停用後端／啟用後端」。編輯網址或 token 後重查工具清單，只停用／啟用不重查，刪除後直接丟掉該後端的查詢。沒有 description 時用 title 當說明。browser 工具確認過一般、已停用、stale、篩選 | PLACEHOLDER |
