import { describe, expect, it } from 'vitest'

import router from '@/router'

describe('router', () => {
  it('首頁是 /，名稱 home', () => {
    expect(router.resolve('/').name).toBe('home')
  })

  it('核准頁是 /approve，名稱 approve（functions/authorize.ts 會導到這裡）', () => {
    expect(router.resolve('/approve?rid=abc').name).toBe('approve')
    expect(router.resolve('/approve?rid=abc').query).toEqual({ rid: 'abc' })
  })

  it('核准頁是延遲載入的，首頁不用先下載它', () => {
    const approve = router.getRoutes().find((r) => r.name === 'approve')!
    expect(typeof approve.components!.default).toBe('function')
  })
})
