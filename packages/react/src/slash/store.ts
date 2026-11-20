import type { SlashCommand } from '@inkwell/core'
import type { ReactNode } from 'react'

export type InkSlashCommand = SlashCommand<ReactNode>

export interface SlashMenuState {
  open: boolean
  query: string
  items: InkSlashCommand[]
  index: number
  /** 光标处的矩形（视口坐标） */
  rect: (() => DOMRect | null) | null
}

const closed: SlashMenuState = { open: false, query: '', items: [], index: 0, rect: null }

/** 斜杠菜单的外部状态；默认菜单和宿主自定义菜单都通过 useSlashMenu() 读取 */
export class SlashStore {
  state: SlashMenuState = closed
  recent: string[] = []
  /** Esc 主动关闭时调用（扩展用它撤防，保证同一个 `/` 不会再次打开菜单） */
  onDismiss: (() => void) | null = null
  private pick: ((c: InkSlashCommand) => void) | null = null
  private listeners = new Set<() => void>()

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  get = () => this.state

  private set(p: Partial<SlashMenuState>) {
    this.state = { ...this.state, ...p }
    for (const l of this.listeners) l()
  }

  show(p: { query: string; items: InkSlashCommand[]; rect: SlashMenuState['rect']; command: (c: InkSlashCommand) => void }) {
    const keep = this.state.open && this.state.query === p.query
    this.pick = p.command
    this.set({ open: true, query: p.query, items: p.items, rect: p.rect ?? null, index: keep ? this.state.index : 0 })
  }
  close() {
    this.pick = null
    if (this.state.open) this.set(closed)
  }
  move(delta: number) {
    const n = this.state.items.length
    if (n) this.set({ index: (this.state.index + delta + n) % n })
  }
  highlight(index: number) {
    if (index !== this.state.index) this.set({ index })
  }
  select(index = this.state.index) {
    const item = this.state.items[index]
    if (!item || !this.pick) return
    this.recent = [item.id, ...this.recent.filter((id) => id !== item.id)].slice(0, 8)
    this.pick(item)
  }
  /** 返回 true 表示已处理 */
  key(e: KeyboardEvent): boolean {
    if (!this.state.open) return false
    if (e.key === 'ArrowDown') return this.move(1), true
    if (e.key === 'ArrowUp') return this.move(-1), true
    if (e.key === 'Enter' || e.key === 'Tab') {
      if (!this.state.items.length) return false
      this.select()
      return true
    }
    if (e.key === 'Escape') {
      this.close()
      this.onDismiss?.()
      return true
    }
    return false
  }
}
