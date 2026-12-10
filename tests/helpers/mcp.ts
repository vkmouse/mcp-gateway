import { META_PROTOCOL_VERSION, PROTOCOL_VERSION } from '@functions/utils/mcpProtocol'
import { url } from './context'

/** 組一個合法的 2026-07-28 MCP 請求：標頭與 body 的 _meta 都帶協定版本；headers 可覆蓋任一標頭。 */
export function mcpRequest(
  method: string,
  params: Record<string, unknown> = {},
  headers: Record<string, string> = {},
  id: string | number = 1,
  path = '/mcp',
): Request {
  const _meta = { [META_PROTOCOL_VERSION]: PROTOCOL_VERSION, ...(params._meta as object | undefined) }
  const name: Record<string, string> =
    method === 'tools/call' && typeof params.name === 'string' ? { 'Mcp-Name': params.name } : {}
  return new Request(url(path), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'MCP-Protocol-Version': PROTOCOL_VERSION,
      'Mcp-Method': method,
      ...name,
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params: { ...params, _meta } }),
  })
}
