import { describe, expect, it } from 'vitest'

import {
  decodeHeaderValue,
  encodeHeaderValue,
  ERR,
  META_PROTOCOL_VERSION,
  paramHeaders,
  PROTOCOL_VERSION,
  SUPPORTED_VERSIONS,
  toolDefinitionProblem,
  unsupportedVersion,
  validateHeaders,
  validateParamHeaders,
} from '@functions/utils/mcpProtocol'

const b64 = (s: string) => `=?base64?${Buffer.from(s).toString('base64')}?=`

function request(headers: Record<string, string>): Request {
  return new Request('https://gateway.test/mcp', { method: 'POST', headers })
}

/** 一組完全合法的新版 tools/list 請求；個別測試只改要測的那一項。 */
function validCall(overrides: { headers?: Record<string, string>; msg?: Record<string, unknown> } = {}) {
  const msg = {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/list',
    params: { _meta: { [META_PROTOCOL_VERSION]: PROTOCOL_VERSION } },
    ...overrides.msg,
  }
  const headers = { 'MCP-Protocol-Version': PROTOCOL_VERSION, 'Mcp-Method': 'tools/list', ...overrides.headers }
  return { request: request(headers), msg }
}

describe('decodeHeaderValue', () => {
  it('沒有 base64 哨兵格式就原樣回傳', () => {
    expect(decodeHeaderValue('echo')).toBe('echo')
  })

  it('解開 =?base64?…?= 的內容', () => {
    expect(decodeHeaderValue(b64('Hello'))).toBe('Hello')
  })

  it('支援 UTF-8 多位元組字元', () => {
    expect(decodeHeaderValue(b64('你好'))).toBe('你好')
  })

  it('不是合法 base64 回 null', () => {
    expect(decodeHeaderValue('=?base64?***?=')).toBeNull()
  })

  it('解出來不是合法 UTF-8 回 null', () => {
    const bad = `=?base64?${Buffer.from([0xff, 0xfe]).toString('base64')}?=`
    expect(decodeHeaderValue(bad)).toBeNull()
  })
})

describe('validateHeaders', () => {
  it('標頭與 body 一致時通過', () => {
    const { request, msg } = validCall()
    expect(validateHeaders(request, msg)).toBeNull()
  })

  it('缺少 MCP-Protocol-Version → -32020', () => {
    const { request: r, msg } = validCall()
    const noVersion = new Request(r.url, { method: 'POST', headers: { 'Mcp-Method': 'tools/list' } })
    expect(validateHeaders(noVersion, msg)).toMatchObject({ status: 400, code: ERR.HEADER_MISMATCH })
  })

  it('版本不支援 → -32022，並列出支援的版本與請求的版本', () => {
    const { request, msg } = validCall({ headers: { 'MCP-Protocol-Version': '2099-01-01' } })
    expect(validateHeaders(request, msg)).toEqual({
      status: 400,
      code: ERR.UNSUPPORTED_VERSION,
      message: 'Unsupported protocol version',
      data: { supported: ['2026-07-28'], requested: '2099-01-01' },
    })
  })

  it('標頭版本與 body 的 _meta 版本不一致 → -32020', () => {
    const { request, msg } = validCall({ msg: { params: { _meta: { [META_PROTOCOL_VERSION]: '2025-06-18' } } } })
    expect(validateHeaders(request, msg)).toMatchObject({ code: ERR.HEADER_MISMATCH })
  })

  it('body 沒有 params 或 _meta → -32020', () => {
    const { request, msg } = validCall({ msg: { params: undefined } })
    expect(validateHeaders(request, msg)).toMatchObject({ code: ERR.HEADER_MISMATCH })
  })

  it('缺少 Mcp-Method → -32020', () => {
    const { msg } = validCall()
    const r = request({ 'MCP-Protocol-Version': PROTOCOL_VERSION })
    expect(validateHeaders(r, msg)).toMatchObject({ code: ERR.HEADER_MISMATCH, message: expect.stringContaining('Mcp-Method') })
  })

  it('Mcp-Method 與 body 的 method 不一致 → -32020', () => {
    const { request, msg } = validCall({ headers: { 'Mcp-Method': 'tools/call' } })
    expect(validateHeaders(request, msg)).toMatchObject({ code: ERR.HEADER_MISMATCH })
  })

  describe('需要 Mcp-Name 的方法', () => {
    const call = (headers: Record<string, string> = {}, name = 'echo') =>
      validCall({
        headers: { 'Mcp-Method': 'tools/call', ...headers },
        msg: { method: 'tools/call', params: { name, _meta: { [META_PROTOCOL_VERSION]: PROTOCOL_VERSION } } },
      })

    it('tools/call：Mcp-Name 與 params.name 一致時通過', () => {
      const { request, msg } = call({ 'Mcp-Name': 'echo' })
      expect(validateHeaders(request, msg)).toBeNull()
    })

    it('tools/call：缺 Mcp-Name → -32020', () => {
      const { request, msg } = call()
      expect(validateHeaders(request, msg)).toMatchObject({ code: ERR.HEADER_MISMATCH })
    })

    it('tools/call：Mcp-Name 與 params.name 不一致 → -32020', () => {
      const { request, msg } = call({ 'Mcp-Name': 'other' })
      expect(validateHeaders(request, msg)).toMatchObject({ code: ERR.HEADER_MISMATCH })
    })

    it('tools/call：Mcp-Name 可用 base64 格式帶非 ASCII 的名稱', () => {
      const { request, msg } = call({ 'Mcp-Name': b64('工具') }, '工具')
      expect(validateHeaders(request, msg)).toBeNull()
    })

    it('tools/call：Mcp-Name 的 base64 壞掉 → -32020', () => {
      const { request, msg } = call({ 'Mcp-Name': '=?base64?***?=' })
      expect(validateHeaders(request, msg)).toMatchObject({ code: ERR.HEADER_MISMATCH })
    })

    it('resources/read 比對的是 params.uri', () => {
      const { request, msg } = validCall({
        headers: { 'Mcp-Method': 'resources/read', 'Mcp-Name': 'file:///a' },
        msg: { method: 'resources/read', params: { uri: 'file:///a', _meta: { [META_PROTOCOL_VERSION]: PROTOCOL_VERSION } } },
      })
      expect(validateHeaders(request, msg)).toBeNull()
    })

    it('tools/list 這類方法不需要 Mcp-Name', () => {
      const { request, msg } = validCall()
      expect(request.headers.get('Mcp-Name')).toBeNull()
      expect(validateHeaders(request, msg)).toBeNull()
    })
  })
})

describe('只講 2026-07-28', () => {
  it('支援的版本只有一個', () => {
    expect(SUPPORTED_VERSIONS).toEqual(['2026-07-28'])
  })

  it('舊世代的版本一律是 unsupported（-32022），不提供相容層', () => {
    for (const v of ['2025-11-25', '2025-06-18', '2025-03-26']) {
      const { request, msg } = validCall({ headers: { 'MCP-Protocol-Version': v } })
      expect(validateHeaders(request, msg)).toMatchObject({ code: ERR.UNSUPPORTED_VERSION })
    }
  })

  it('unsupportedVersion 帶出支援的版本與請求的版本', () => {
    expect(unsupportedVersion('1999-01-01')).toEqual({
      status: 400,
      code: ERR.UNSUPPORTED_VERSION,
      message: 'Unsupported protocol version',
      data: { supported: ['2026-07-28'], requested: '1999-01-01' },
    })
  })
})

describe('encodeHeaderValue', () => {
  it('可以直接放進標頭的 ASCII 原樣回傳', () => {
    expect(encodeHeaderValue('us-west1')).toBe('us-west1')
    expect(encodeHeaderValue('a b, c;d')).toBe('a b, c;d')
  })

  it.each([
    ['非 ASCII', '你好'],
    ['控制字元', 'a\nb'],
    ['前面有空白', ' x'],
    ['後面有空白', 'x '],
    ['空字串', ''],
    ['本身長得像哨兵格式', '=?base64?abc?='],
  ])('%s 用 Base64 哨兵格式', (_label, value) => {
    const encoded = encodeHeaderValue(value)
    expect(encoded).toMatch(/^=\?base64\?.*\?=$/)
    expect(decodeHeaderValue(encoded)).toBe(value)
  })

  it('和 mcp-adapter 的編碼結果一致（同一個值兩邊要產生同一個標頭）', () => {
    expect(encodeHeaderValue('你好')).toBe(b64('你好'))
    expect(encodeHeaderValue('')).toBe('=?base64??=')
  })
})

describe('paramHeaders', () => {
  const schema = {
    type: 'object',
    properties: {
      region: { type: 'string', 'x-mcp-header': 'Region' },
      count: { type: 'integer', 'x-mcp-header': 'Count' },
      dry: { type: 'boolean', 'x-mcp-header': 'Dry' },
      note: { type: 'string' },
      nested: {
        type: 'object',
        properties: { zone: { type: 'string', 'x-mcp-header': 'Zone' } },
      },
    },
  }

  it('依 x-mcp-header 標註取值，標頭名稱是 Mcp-Param-<名稱>（文字尚未編碼）', () => {
    expect(paramHeaders(schema, { region: 'eu', count: 3, dry: false, note: 'x' })).toEqual([
      ['Mcp-Param-Region', 'eu'],
      ['Mcp-Param-Count', '3'],
      ['Mcp-Param-Dry', 'false'],
    ])
  })

  it('沿著 properties 走進巢狀物件', () => {
    expect(paramHeaders(schema, { nested: { zone: 'a' } })).toEqual([['Mcp-Param-Zone', 'a']])
  })

  it('值不存在、為 null、為小數或物件就略過', () => {
    expect(paramHeaders(schema, { region: null, count: 1.5, dry: {} })).toEqual([])
    expect(paramHeaders(schema, {})).toEqual([])
    expect(paramHeaders(schema, undefined)).toEqual([])
  })

  it('schema 不是物件、沒有 properties 時回空陣列', () => {
    expect(paramHeaders(undefined, { a: 1 })).toEqual([])
    expect(paramHeaders({ type: 'object' }, { a: 1 })).toEqual([])
  })

  it('標註的名稱不是合法的標頭 token 就略過', () => {
    const bad = { properties: { a: { 'x-mcp-header': 'Bad Name' }, b: { 'x-mcp-header': 5 } } }
    expect(paramHeaders(bad, { a: 'x', b: 'y' })).toEqual([])
  })
})

describe('validateParamHeaders', () => {
  const expected: Array<[string, string]> = [['Mcp-Param-Region', 'eu']]

  it('標頭與 body 一致時通過；沒有要鏡射的參數也通過', () => {
    expect(validateParamHeaders(request({ 'Mcp-Param-Region': 'eu' }), expected)).toBeNull()
    expect(validateParamHeaders(request({}), [])).toBeNull()
  })

  it('標頭名稱不分大小寫', () => {
    expect(validateParamHeaders(request({ 'mcp-param-region': 'eu' }), expected)).toBeNull()
  })

  it('body 有值但標頭缺少 → -32020', () => {
    expect(validateParamHeaders(request({}), expected)).toMatchObject({
      status: 400,
      code: ERR.HEADER_MISMATCH,
      message: expect.stringContaining('Mcp-Param-Region'),
    })
  })

  it('標頭與 body 的值不同 → -32020', () => {
    expect(validateParamHeaders(request({ 'Mcp-Param-Region': 'us' }), expected)).toMatchObject({ code: ERR.HEADER_MISMATCH })
  })

  it('標頭可以用 Base64 哨兵格式帶非 ASCII 的值；壞掉的 Base64 → -32020', () => {
    expect(validateParamHeaders(request({ 'Mcp-Param-Region': b64('東京') }), [['Mcp-Param-Region', '東京']])).toBeNull()
    expect(validateParamHeaders(request({ 'Mcp-Param-Region': '=?base64?***?=' }), expected)).toMatchObject({
      code: ERR.HEADER_MISMATCH,
    })
  })

  it('client 多帶的、schema 沒標註的 Mcp-Param-* 不管', () => {
    expect(validateParamHeaders(request({ 'Mcp-Param-Region': 'eu', 'Mcp-Param-Extra': 'x' }), expected)).toBeNull()
  })
})

describe('toolDefinitionProblem', () => {
  const tool = (properties: Record<string, unknown>, name = 't') => ({ name, inputSchema: { type: 'object', properties } })

  it('一般的工具定義（含沒有 inputSchema 的）合法', () => {
    expect(toolDefinitionProblem(tool({ a: { type: 'string' } }))).toBeNull()
    expect(toolDefinitionProblem({ name: 'bare' })).toBeNull()
  })

  it('合法的 x-mcp-header 標註通過（string / integer / boolean，nullable 也可以，型別省略也不擋）', () => {
    const ok = tool({
      a: { type: 'string', 'x-mcp-header': 'A' },
      b: { type: 'integer', 'x-mcp-header': 'B' },
      c: { type: 'boolean', 'x-mcp-header': 'C' },
      d: { type: ['string', 'null'], 'x-mcp-header': 'D' },
      e: { 'x-mcp-header': 'E' },
    })
    expect(toolDefinitionProblem(ok)).toBeNull()
  })

  it.each([
    [{ name: '' }, 'no name'],
    [{ name: 5 }, 'no name'],
    ['not an object', 'no name'],
    [null, 'no name'],
  ])('名稱缺漏的 %j 不合法', (value, text) => {
    expect(toolDefinitionProblem(value)).toContain(text)
  })

  it.each([
    ['名稱不是字串', { 'x-mcp-header': 5 }],
    ['名稱是空字串', { 'x-mcp-header': '' }],
    ['名稱含空白', { 'x-mcp-header': 'Bad Name' }],
    ['名稱含冒號', { 'x-mcp-header': 'a:b' }],
    ['型別是 number（規格不允許）', { type: 'number', 'x-mcp-header': 'N' }],
    ['型別是 object', { type: 'object', 'x-mcp-header': 'O' }],
    ['型別是 array', { type: 'array', 'x-mcp-header': 'L' }],
    ['型別陣列裡只有 null', { type: ['null'], 'x-mcp-header': 'Z' }],
  ])('%s → 不合法', (_label, prop) => {
    expect(toolDefinitionProblem(tool({ p: prop }))).not.toBeNull()
  })

  it('標頭名稱重複（不分大小寫）不合法，巢狀的也算', () => {
    expect(
      toolDefinitionProblem(tool({ a: { type: 'string', 'x-mcp-header': 'Same' }, b: { type: 'string', 'x-mcp-header': 'same' } })),
    ).toContain('more than once')
    expect(
      toolDefinitionProblem(
        tool({
          a: { type: 'string', 'x-mcp-header': 'Dup' },
          n: { type: 'object', properties: { z: { type: 'string', 'x-mcp-header': 'DUP' } } },
        }),
      ),
    ).toContain('more than once')
  })

  it('巢狀物件裡的不合法標註也抓得到', () => {
    const nested = tool({ n: { type: 'object', properties: { z: { type: 'number', 'x-mcp-header': 'Z' } } } })
    expect(toolDefinitionProblem(nested)).not.toBeNull()
  })
})
