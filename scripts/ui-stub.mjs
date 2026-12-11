// 驗證管理介面用的假資料伺服器：本機沒有 Cloudflare Access，也不想連真的後端時使用。
//   npm run build-only && node scripts/ui-stub.mjs     # 預設埠 11002，可用 STUB_PORT 改
// 提供 dist/client 的靜態檔，並用假資料回應管理介面會打的 /api/*。
// 登入頁隨便填 Client ID / Secret 都會過；改名、解除綁定、停用、刪除會改到記憶體裡的資料，重開就還原。
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const PORT = Number(process.env.STUB_PORT ?? 11002)
const ROOT = fileURLToPath(new URL('../dist/client', import.meta.url))
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' }

const nowS = () => Math.floor(Date.now() / 1000)
const hour = 3600

const backends = [
  { name: 'github', url: 'https://adapter.example.com/mcp/github', enabled: true, created_at: nowS() - 9 * hour, updated_at: nowS() - 9 * hour },
  { name: 'browser', url: 'https://adapter.example.com/mcp/browser', enabled: true, created_at: nowS() - 8 * hour, updated_at: nowS() - 8 * hour },
  { name: 'notes', url: 'https://notes.example.com/mcp', enabled: false, created_at: nowS() - 7 * hour, updated_at: nowS() - 7 * hour },
]

let clients = [
  { client_id: 'c1', client_name: 'Claude', redirect_uri: 'https://claude.ai/api/mcp/auth_callback', last_issued_at: nowS() - 600 },
  { client_id: 'c2', client_name: 'ChatGPT', redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect', last_issued_at: nowS() - 3 * 86400 },
]

const toolsOf = {
  github: [
    ['create_issue', 'Create issue', 'Create a new issue in a repository. Supports labels, assignees and a milestone, and returns the issue number and URL.'],
    ['list_issues', 'List issues', 'List issues in a repository, filtered by state, label or assignee.'],
    ['get_issue', null, 'Get one issue with its comments.'],
    ['create_pull_request', 'Create pull request', 'Open a pull request from a branch.'],
    ['list_pull_requests', null, 'List pull requests.'],
    ['merge_pull_request', null, 'Merge a pull request using the chosen strategy.'],
    ['search_code', null, 'Search code across repositories.'],
    ['get_file_contents', null, 'Read a file or directory from a repository.'],
    ['create_branch', null, 'Create a branch from a commit.'],
    ['list_commits', null, 'List commits on a branch.'],
    ['list_repos', null, 'List repositories for the authenticated user.'],
    ['fork_repo', null, 'Fork a repository.'],
    ['add_comment', null, 'Comment on an issue or pull request.'],
    ['get_user', null, ''],
  ].map(([name, title, description]) => ({ name, ...(title ? { title } : {}), ...(description ? { description } : {}) })),
  browser: [{ name: 'navigate', description: 'Open a URL.' }, { name: 'screenshot', description: 'Take a screenshot of the page.' }],
  notes: [{ name: 'search_notes', description: 'Search notes.' }],
}

function statuses() {
  const t = nowS()
  return backends.map((b) => {
    const state = !b.enabled ? 'disabled' : b.name === 'browser' ? 'offline' : 'online'
    return {
      name: b.name,
      state,
      enabled: b.enabled,
      latency_ms: state === 'online' ? 42 : 0,
      tool_count: state === 'online' ? toolsOf[b.name].length : null,
      host: new URL(b.url).host,
      checked_at: t,
    }
  })
}

const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

async function readBody(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
  } catch {
    return {}
  }
}

async function api(req, res, pathname) {
  const delay = (ms) => new Promise((r) => setTimeout(r, ms))
  if (pathname === '/api/auth/login' || pathname === '/api/auth/refresh') return send(res, 200, { status: 'ok' })
  if (pathname === '/api/backends' && req.method === 'GET') return send(res, 200, { backends })
  if (pathname === '/api/backends/status') {
    await delay(400)
    return send(res, 200, { backends: statuses() })
  }

  const tools = pathname.match(/^\/api\/backends\/([^/]+)\/tools$/)
  if (tools) {
    const name = decodeURIComponent(tools[1])
    if (!toolsOf[name]) return send(res, 404, { error: 'not_found' })
    await delay(300)
    return send(res, 200, { tools: toolsOf[name], fetched_at: nowS() - 120, stale: name === 'browser' })
  }

  const one = pathname.match(/^\/api\/backends\/([^/]+)$/)
  if (one) {
    const name = decodeURIComponent(one[1])
    const b = backends.find((x) => x.name === name)
    if (!b) return send(res, 404, { error: 'not_found' })
    if (req.method === 'DELETE') {
      backends.splice(backends.indexOf(b), 1)
      return send(res, 200, { status: 'deleted' })
    }
    if (req.method === 'PUT') {
      const body = await readBody(req)
      if (typeof body.url === 'string') b.url = body.url
      if (typeof body.enabled === 'boolean') b.enabled = body.enabled
      return send(res, 200, { backend: b })
    }
  }

  if (pathname === '/api/clients' && req.method === 'GET') return send(res, 200, { clients })

  const client = pathname.match(/^\/api\/clients\/([^/]+)$/)
  if (client) {
    const c = clients.find((x) => x.client_id === decodeURIComponent(client[1]))
    if (!c) return send(res, 404, { error: 'not_found' })
    if (req.method === 'PUT') {
      const body = await readBody(req)
      const name = typeof body.client_name === 'string' ? body.client_name.trim() : ''
      if (name === '') return send(res, 400, { error: 'invalid_request', message: '名稱不能是空的。' })
      if (name.length > 100) return send(res, 400, { error: 'invalid_request', message: '名稱最多 100 個字。' })
      c.client_name = name
      return send(res, 200, { client: c })
    }
    if (req.method === 'DELETE') {
      clients = clients.filter((x) => x !== c)
      return send(res, 200, { status: 'unbound' })
    }
  }

  return send(res, 404, { error: 'not_found' })
}

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x')
  if (pathname.startsWith('/api/')) return api(req, res, pathname)
  const file = normalize(join(ROOT, pathname === '/' ? 'index.html' : pathname))
  if (!file.startsWith(ROOT)) return send(res, 403, { error: 'forbidden' })
  try {
    // 先讀檔再送標頭：讀失敗（例如 /backends/github 不是檔案）才能改送 index.html
    const body = await readFile(file)
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' })
    res.end(body)
  } catch {
    // 單頁應用：找不到的路徑都交給 index.html，由管理介面的路由處理
    res.writeHead(200, { 'Content-Type': TYPES['.html'] })
    res.end(await readFile(join(ROOT, 'index.html')))
  }
}).listen(PORT, '0.0.0.0', () => console.log(`ui-stub 在 http://127.0.0.1:${PORT}`))
