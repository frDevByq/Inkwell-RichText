import type { ResolvedMotion } from '@inkwell/core'
import type { Editor } from '@tiptap/core'
import { type ComponentType, createContext, useContext, useSyncExternalStore } from 'react'
import type { InkCodeBlockOptions } from './code/options'
import type { ContextMenuContext, ContextMenuStore, InkContextMenuItem } from './menu/store'
import type { SlashStore } from './slash/store'

export interface InkwellComponents {
  SlashMenu?: ComponentType | null
  /** 替换右键菜单；传 null 不渲染（事件仍被接管，需关闭请用 Root 的 contextMenu={false}） */
  ContextMenu?: ComponentType | null
}

export interface InkwellContextValue {
  editor: Editor
  motion: ResolvedMotion
  /** 已解析的配色（system 已换成 light / dark） */
  scheme: 'light' | 'dark'
  slash: SlashStore
  contextMenu: ContextMenuStore
  /** 块菜单项（拖拽柄单击）；返回 null 表示关闭 */
  blockMenu: () => ((ctx: ContextMenuContext) => InkContextMenuItem[]) | null
  components: InkwellComponents
  codeBlock: InkCodeBlockOptions
  /** 主题根节点，浮层 portal 到这里以继承 CSS 变量 */
  root: HTMLElement | null
}

export const InkwellContext = createContext<InkwellContextValue | null>(null)

export function useInkwell(): InkwellContextValue {
  const ctx = useContext(InkwellContext)
  if (!ctx) throw new Error('Inkwell 组件必须放在 <Inkwell.Root> 内')
  return ctx
}

export const useInkwellEditor = () => useInkwell().editor
export const useInkwellMotion = () => useInkwell().motion

/** 斜杠菜单状态与操作，用于替换默认菜单 */
export function useSlashMenu() {
  const { slash } = useInkwell()
  const state = useSyncExternalStore(slash.subscribe, slash.get, slash.get)
  return {
    ...state,
    select: (i?: number) => slash.select(i),
    highlight: (i: number) => slash.highlight(i),
    close: () => slash.close(),
  }
}

/** 右键菜单状态与操作，用于替换默认菜单 */
export function useContextMenu() {
  const { contextMenu } = useInkwell()
  const state = useSyncExternalStore(contextMenu.subscribe, contextMenu.get, contextMenu.get)
  return {
    ...state,
    /** 第 level 层的菜单项 */
    list: (level: number) => contextMenu.list(level, state),
    hover: (level: number, index: number) => contextMenu.hover(level, index),
    activate: (level: number, index: number) => contextMenu.activate(level, index),
    close: () => contextMenu.close(),
  }
}
