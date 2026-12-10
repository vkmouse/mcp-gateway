import { jsonResponse } from './http'
import type { RpcId } from './mcpProtocol'

export function rpcResult(id: RpcId, result: Record<string, unknown>): Response {
  return jsonResponse({ jsonrpc: '2.0', id, result })
}

export function rpcError(id: RpcId, status: number, code: number, message: string, data?: unknown): Response {
  return jsonResponse({ jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } }, status)
}
