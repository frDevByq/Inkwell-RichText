import { describe, expect, it } from 'vitest'
import { type ContextMenuContext, ContextMenuStore, type InkContextMenuItem, resolveMenuItems } from './store'

const ctx = { empty: false } as ContextMenuContext
const key = (key: string) => new KeyboardEvent('keydown', { key })

const items: InkContextMenuItem[] = [
  { id: 'a', title: 'A', group: '1' },
  { id: 'b', title: 'B', group: '1', disabled: () => true },
  { id: 'c', title: 'C', group: '2', hidden: () => true },
  { id: 'd', title: 'D', group: '2', children: [{ id: 'd1', title: 'D1' }, { id: 'd2', title: 'D2' }] },
  { id: 'e', title: 'E', group: '3', children: [{ id: 'e1', title: 'E1', hidden: () => true }] },
]

describe('resolveMenuItems', () => {
  it('过滤隐藏项和空子菜单，按 group 变化插入分隔', () => {
    const r = resolveMenuItems(items, ctx)
    expect(r.map((x) => x.item.id)).toEqual(['a', 'b', 'd'])
    expect(r.map((x) => x.separated)).toEqual([false, false, true])
    expect(r[1]!.disabled).toBe(true)
    expect(r[2]!.children?.map((x) => x.item.id)).toEqual(['d1', 'd2'])
  })
})

describe('ContextMenuStore', () => {
  const open = (keyboard = false) => {
    const s = new ContextMenuStore()
    s.show({ x: 0, y: 0, items: resolveMenuItems(items, ctx), ctx, keyboard })
    return s
  }

  it('键盘导航跳过禁用项并循环', () => {
    const s = open()
    expect(s.state.trail).toEqual([-1])
    s.key(key('ArrowDown'))
    expect(s.state.trail).toEqual([0])
    s.key(key('ArrowDown'))
    expect(s.state.trail).toEqual([2])
    s.key(key('ArrowDown'))
    expect(s.state.trail).toEqual([0])
    s.key(key('ArrowUp'))
    expect(s.state.trail).toEqual([2])
  })

  it('键盘唤起时高亮首项', () => {
    expect(open(true).state.trail).toEqual([0])
  })

  it('右方向键展开子菜单，左方向键 / Esc 逐层返回', () => {
    const s = open()
    s.key(key('End'))
    s.key(key('ArrowRight'))
    expect(s.state).toMatchObject({ trail: [2, 0], level: 1 })
    expect(s.list(1).map((x) => x.item.id)).toEqual(['d1', 'd2'])
    s.key(key('ArrowLeft'))
    expect(s.state).toMatchObject({ trail: [2], level: 0 })
    s.key(key('ArrowRight'))
    s.key(key('Escape'))
    expect(s.state.open).toBe(true)
    s.key(key('Escape'))
    expect(s.state.open).toBe(false)
  })

  it('执行叶子项后关闭并传入上下文', () => {
    const s = new ContextMenuStore()
    let got: unknown = null
    s.show({ x: 0, y: 0, items: resolveMenuItems([{ id: 'x', title: 'X', run: (c) => void (got = c) }], ctx), ctx })
    s.activate(0, 0)
    expect(got).toBe(ctx)
    expect(s.state.open).toBe(false)
  })

  it('悬停有子菜单的项时展开，悬停其他项时收起', () => {
    const s = open()
    s.hover(0, 2)
    expect(s.state.trail).toEqual([2, -1])
    s.hover(0, 0)
    expect(s.state.trail).toEqual([0])
  })
})
