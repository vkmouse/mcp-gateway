// 假的後端 MCP server：只講新版（2026-07-28），用來在沒有真正後端時測 gateway。
//   node scripts/mock-backend.mjs            # 預設埠 8765、token 讀 MOCK_TOKEN 或 .dev.vars
// 測試用控制口（不需要 token，只綁 127.0.0.1）：
//   GET  /__last            最近一次 tools/call 收到的 headers 與 body
//   POST /__mode?m=ok|down|reject|html   切換行為（down = 530、reject = 401、html = 回 HTML）
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'

const PORT = Number(process.env.MOCK_PORT ?? 8765)
const VERSION = '2026-07-28'

function readToken() {
  if (process.env.MOCK_TOKEN) return process.env.MOCK_TOKEN
  try {
    const m = readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8').match(/^MOCK_TOKEN=(.*)$/m)
    if (m) return m[1].trim()
  } catch {}
  throw new Error('找不到 MOCK_TOKEN（環境變數或 .dev.vars）')
}
const TOKEN = readToken()

const TOOLS = [
  {
    name: 'echo',
    description: 'Echo back the given text.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  },
  {
    name: 'slow',
    description: 'Wait for ms milliseconds (SSE keep-alive comments while waiting), then answer.',
    inputSchema: { type: 'object', properties: { ms: { type: 'number' } }, required: ['ms'] },
  },
]

let mode = 'ok'
let last = null

const rpc = (id, result) => ({ jsonrpc: '2.0', id, result })
const rpcErr = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } })

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type })
  res.end(typeof body === 'string' ? body : JSON.stringify(body))
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/__last') return send(res, 200, last ?? {})
  if (url.pathname === '/__mode') {
    mode = url.searchParams.get('m') ?? 'ok'
    return send(res, 200, { mode })
  }
  if (url.pathname !== '/mcp' || req.method !== 'POST') return send(res, 404, { error: 'not_found' })

  const chunks = []
  for await (const c of req) chunks.push(c)
  const text = Buffer.concat(chunks).toString('utf8')

  if (mode === 'down') return send(res, 530, 'tunnel down', 'text/plain')
  if (mode === 'reject') return send(res, 401, { error: 'unauthorized' })
  if (mode === 'html') return send(res, 200, '<html>login</html>', 'text/html')
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(res, 401, { error: 'unauthorized' })

  let msg
  try {
    msg = JSON.parse(text)
  } catch {
    return send(res, 400, rpcErr(null, -32700, 'Parse error'))
  }
  const params = msg.params ?? {}
  const meta = params._meta ?? {}
  const h = req.headers
  // 新版的檢查：header 與 body 要一致，缺任何一個都拒絕
  if (h['mcp-protocol-version'] !== VERSION || meta['io.modelcontextprotocol/protocolVersion'] !== VERSION) {
    return send(res, 400, rpcErr(msg.id ?? null, -32020, 'Header mismatch: protocol version'))
  }
  if (h['mcp-method'] !== msg.method) return send(res, 400, rpcErr(msg.id, -32020, 'Header mismatch: method'))
  if (msg.method === 'tools/call' && h['mcp-name'] !== params.name) {
    return send(res, 400, rpcErr(msg.id, -32020, 'Header mismatch: name'))
  }

  if (msg.method === 'tools/list') {
    return send(res, 200, rpc(msg.id, { resultType: 'complete', tools: TOOLS, ttlMs: 60000, cacheScope: 'private' }))
  }

  if (msg.method === 'tools/call') {
    last = { headers: h, body: msg }
    if (params.arguments?.drop) {
      // 模擬串流到一半後端斷線
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.write(':\n\n')
      setTimeout(() => res.destroy(), 200)
      return
    }
    if (params.name === 'echo') {
      const out = rpc(msg.id, {
        resultType: 'complete',
        content: [{ type: 'text', text: `echo: ${params.arguments?.text ?? ''}` }],
      })
      return send(res, 200, out)
    }
    if (params.name === 'slow') {
      // 立刻回 SSE 標頭，等待期間每秒送一行註解，最後才送結果
      const ms = Number(params.arguments?.ms ?? 1000)
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
      const timer = setInterval(() => res.write(':\n\n'), 1000)
      await new Promise((r) => setTimeout(r, ms))
      clearInterval(timer)
      const out = rpc(msg.id, { resultType: 'complete', content: [{ type: 'text', text: `slow done after ${ms}ms` }] })
      res.end(`event: message\ndata: ${JSON.stringify(out)}\n\n`)
      return
    }
    return send(res, 200, rpc(msg.id, { resultType: 'complete', content: [{ type: 'text', text: 'unknown tool' }], isError: true }))
  }

  return send(res, 404, rpcErr(msg.id ?? null, -32601, `Method not found: ${msg.method}`))
}).listen(PORT, '127.0.0.1', () => console.log(`mock backend listening on http://127.0.0.1:${PORT}/mcp`))
