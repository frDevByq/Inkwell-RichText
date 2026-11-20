import type { Editor } from '@tiptap/core'
import type { ReactNode } from 'react'

export interface ContextMenuContext {
  editor: Editor
  /** 右键位置对应的文档位置；键盘唤起时为选区 head */
  pos: number
  /** 打开菜单时选区是否为空 */
  empty: boolean
  /** 右键命中的元素（键盘唤起时为编辑器根节点） */
  target: Element | null
  /** 原始事件 */
  event: MouseEvent
}

type Pred = (ctx: ContextMenuContext) => boolean

export interface InkContextMenuItem {
  id: string
  title: ReactNode
  icon?: ReactNode
  /** 右侧的快捷键提示，仅展示 */
  shortcut?: string
  /** 相邻且 group 不同的项之间画分隔线 */
  group?: string
  danger?: boolean
  hidden?: Pred
  disabled?: Pred
  /** 勾选态（如当前选区已加粗） */
  checked?: Pred
  /** 有 children 时忽略 run，作为子菜单 */
  children?: InkContextMenuItem[] | ((ctx: ContextMenuContext) => InkContextMenuItem[])
  run?: (ctx: ContextMenuContext) => void | Promise<void>
}

export interface ResolvedMenuItem {
  item: InkContextMenuItem
  disabled: boolean
  checked: boolean
  /** 前面是否画分隔线 */
  separated: boolean
  children: ResolvedMenuItem[] | null
}

export interface ContextMenuState {
  open: boolean
  /** 每次打开递增，用作动画 key */
  seq: number
  /** 视口坐标 */
  x: number
  y: number
  items: ResolvedMenuItem[]
  ctx: ContextMenuContext | null
  /** 每一层的高亮项（-1 表示无），长度 = 已展开的层数 */
  trail: number[]
  /** 键盘焦点所在层 */
  level: number
}

const closed: Omit<ContextMenuState, 'seq'> = { open: false, x: 0, y: 0, items: [], ctx: null, trail: [-1], level: 0 }

export function resolveMenuItems(items: InkContextMenuItem[], ctx: ContextMenuContext): ResolvedMenuItem[] {
  const out: ResolvedMenuItem[] = []
  for (const item of items) {
    if (item.hidden?.(ctx)) continue
    let children: ResolvedMenuItem[] | null = null
    if (item.children) {
      const raw = typeof item.children === 'function' ? item.children(ctx) : item.children
      children = resolveMenuItems(raw, ctx)
      if (!children.length) continue
    }
    const prev = out[out.length - 1]
    out.push({
      item,
      disabled: item.disabled?.(ctx) ?? false,
      checked: item.checked?.(ctx) ?? false,
      separated: !!prev && (prev.item.group ?? '') !== (item.group ?? ''),
      children,
    })
  }
  return out
}

/** 右键菜单的外部状态；默认菜单和宿主自定义菜单都通过 useContextMenu() 读取 */
export class ContextMenuStore {
  state: ContextMenuState = { ...closed, seq: 0 }
  private listeners = new Set<() => void>()

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  get = () => this.state

  private set(p: Partial<ContextMenuState>) {
    this.state = { ...this.state, ...p }
    for (const l of this.listeners) l()
  }

  show(p: { x: number; y: number; items: ResolvedMenuItem[]; ctx: ContextMenuContext; keyboard?: boolean }) {
    this.set({
      open: true,
      seq: this.state.seq + 1,
      x: p.x,
      y: p.y,
      items: p.items,
      ctx: p.ctx,
      trail: [p.keyboard ? this.next(p.items, -1, 1) : -1],
      level: 0,
    })
  }
  close() {
    if (this.state.open) this.set(closed)
  }

  /** 第 level 层的列表 */
  list(level: number, s = this.state): ResolvedMenuItem[] {
    let items = s.items
    for (let i = 0; i < level; i++) items = items[s.trail[i] ?? -1]?.children ?? []
    return items
  }

  private next(items: ResolvedMenuItem[], from: number, delta: number): number {
    const n = items.length
    for (let k = 1; k <= n; k++) {
      const i = (((from + delta * k) % n) + n) % n
      if (!items[i]!.disabled) return i
    }
    return -1
  }

  /** 鼠标移入：高亮该项，有子菜单就展开，否则收起更深的层 */
  hover(level: number, index: number) {
    const item = this.list(level)[index]
    if (!item) return
    const trail = this.state.trail.slice(0, level + 1)
    if (trail[level] === index && this.state.trail.length > level + 1 && item.children) return
    trail[level] = item.disabled ? -1 : index
    if (item.children && !item.disabled) trail.push(-1)
    this.set({ trail, level })
  }

  activate(level: number, index: number) {
    const r = this.list(level)[index]
    const ctx = this.state.ctx
    if (!r || r.disabled || !ctx) return
    if (r.children) {
      const trail = this.state.trail.slice(0, level + 1)
      trail[level] = index
      trail.push(this.next(r.children, -1, 1))
      this.set({ trail, level: level + 1 })
      return
    }
    this.close()
    void r.item.run?.(ctx)
  }

  /** 返回 true 表示已处理 */
  key(e: KeyboardEvent): boolean {
    const s = this.state
    if (!s.open) return false
    const L = s.level
    const items = this.list(L)
    const cur = s.trail[L] ?? -1
    const moveTo = (i: number) => {
      const trail = s.trail.slice(0, L + 1)
      trail[L] = i
      this.set({ trail })
    }
    switch (e.key) {
      case 'ArrowDown':
        moveTo(this.next(items, cur, 1))
        return true
      case 'ArrowUp':
        moveTo(this.next(items, cur < 0 ? 0 : cur, -1))
        return true
      case 'Home':
        moveTo(this.next(items, -1, 1))
        return true
      case 'End':
        moveTo(this.next(items, 0, -1))
        return true
      case 'ArrowRight':
        if (items[cur]?.children) this.activate(L, cur)
        return true
      case 'ArrowLeft':
        if (L > 0) this.set({ trail: s.trail.slice(0, L), level: L - 1 })
        return true
      case 'Enter':
      case ' ':
        if (cur >= 0) this.activate(L, cur)
        return true
      case 'Escape':
        if (L > 0) this.set({ trail: s.trail.slice(0, L), level: L - 1 })
        else this.close()
        return true
      case 'Tab':
        this.close()
        return true
      default:
        // 菜单打开时吞掉其余按键，避免误输入；修饰键组合（复制等快捷键）放行并关闭菜单
        if (e.metaKey || e.ctrlKey || e.altKey) {
          this.close()
          return false
        }
        return e.key.length === 1
    }
  }
}
