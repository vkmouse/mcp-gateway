import { describe, expect, it } from 'vitest'

import { isBackendName, NAMESPACE_SEP, qualifyToolName, RESERVED_BACKEND_NAMES, splitToolName } from '@functions/utils/namespace'

describe('isBackendName', () => {
  it.each(['a', 'github', 'my-docs', '0', '123-abc', 'a'.repeat(32)])('%s 是合法的後端名稱', (name) => {
    expect(isBackendName(name)).toBe(true)
  })

  it.each(['', 'Github', 'my_docs', 'a b', 'a/b', 'a.b', '中文', 'a'.repeat(33), 'a__b'])('%j 不合法', (name) => {
    expect(isBackendName(name)).toBe(false)
  })

  it('不是字串也不合法', () => {
    expect(isBackendName(undefined)).toBe(false)
    expect(isBackendName(5)).toBe(false)
  })
})

describe('命名空間', () => {
  it('分隔符是兩個底線', () => {
    expect(NAMESPACE_SEP).toBe('__')
  })

  it('qualifyToolName 組出 <後端>__<工具>', () => {
    expect(qualifyToolName('github', 'create_issue')).toBe('github__create_issue')
  })

  it('splitToolName 以第一個 __ 切開，工具名稱原樣保留（工具自己含 __ 也沒問題）', () => {
    expect(splitToolName('github__create_issue')).toEqual({ backend: 'github', tool: 'create_issue' })
    expect(splitToolName('docs__a__b')).toEqual({ backend: 'docs', tool: 'a__b' })
  })

  it('和 qualifyToolName 互為反運算', () => {
    for (const [backend, tool] of [['a', 'b'], ['my-docs', 'x__y'], ['z9', '_under']] as const) {
      expect(splitToolName(qualifyToolName(backend, tool))).toEqual({ backend, tool })
    }
  })

  it.each(['plain', '__tool', 'github__', 'Bad__tool', 'a b__tool', `${'a'.repeat(33)}__t`, ''])(
    '切不開的 %j 回 null',
    (name) => {
      expect(splitToolName(name)).toBeNull()
    },
  )

  it('保留字包含 status（/api/backends/status 是靜態路由）', () => {
    expect(RESERVED_BACKEND_NAMES).toContain('status')
  })
})
