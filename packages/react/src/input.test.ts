import { describe, expect, it } from 'vitest'
import { occludedHeight, resolveInput } from './input'

describe('resolveInput', () => {
  it('auto 跟随 coarse 判断', () => {
    expect(resolveInput('auto', true)).toBe(true)
    expect(resolveInput('auto', false)).toBe(false)
    expect(resolveInput(undefined, true)).toBe(true)
  })

  it('touch / pointer 强制指定，不看 coarse', () => {
    expect(resolveInput('touch', false)).toBe(true)
    expect(resolveInput('pointer', true)).toBe(false)
  })
})

describe('occludedHeight', () => {
  it('布局视口底部减去 visualViewport 可见底部', () => {
    // 布局视口 800，可见区域高 500、顶部偏移 0 → 被键盘遮挡 300
    expect(occludedHeight(800, { height: 500, offsetTop: 0 })).toBe(300)
  })

  it('页面滚动导致 offsetTop 变化时仍按可见底部计算', () => {
    expect(occludedHeight(800, { height: 500, offsetTop: 40 })).toBe(260)
  })

  it('没有遮挡或没有 visualViewport 时为 0', () => {
    expect(occludedHeight(800, { height: 800, offsetTop: 0 })).toBe(0)
    expect(occludedHeight(800, null)).toBe(0)
  })

  it('不返回负数（可见区域大于布局视口的异常情况）', () => {
    expect(occludedHeight(800, { height: 900, offsetTop: 0 })).toBe(0)
  })
})
