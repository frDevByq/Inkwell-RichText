import { describe, expect, it } from 'vitest'
import { boundsOf, type SelectionMenuGate, shouldShowSelectionMenu } from './selection'

const ok: SelectionMenuGate = {
  enabled: true,
  focused: true,
  textSelection: true,
  inCode: false,
  composing: false,
  contextMenuOpen: false,
  settled: true,
  hasItems: true,
}

describe('shouldShowSelectionMenu', () => {
  it('文字选区、聚焦、稳定、有项时显示', () => {
    expect(shouldShowSelectionMenu(ok)).toBe(true)
  })

  it.each<[string, Partial<SelectionMenuGate>]>([
    ['关闭', { enabled: false }],
    ['失焦', { focused: false }],
    ['选区为空 / 非文字选区', { textSelection: false }],
    ['代码块内', { inCode: true }],
    ['组字中', { composing: true }],
    ['右键菜单打开', { contextMenuOpen: true }],
    ['未稳定（拖动中）', { settled: false }],
    ['没有可见项', { hasItems: false }],
  ])('%s 时隐藏', (_, patch) => {
    expect(shouldShowSelectionMenu({ ...ok, ...patch })).toBe(false)
  })
})

describe('boundsOf', () => {
  it('取两端坐标的并集（多行选区）', () => {
    const a = { left: 100, top: 200, right: 110, bottom: 220 }
    const b = { left: 40, top: 260, right: 300, bottom: 280 }
    expect(boundsOf(a, b)).toEqual({ left: 40, top: 200, right: 300, bottom: 280 })
  })
})
