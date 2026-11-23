import type { BlockChange, InkwellDoc } from '@inkwell/collab'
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
  /** 替换选区浮动菜单；传 null 不渲染（需关闭请用 Root 的 selectionMenu={false}） */
  SelectionMenu?: ComponentType | null
}

export interface InkwellContextValue {
  editor: Editor
  motion: ResolvedMotion
  /**
   * 是否为触屏模式（Root 的 input 解析结果）。触屏下不渲染自定义光标 / 选区 / 组字镜像，
   * 右键菜单交给系统，块拖拽柄跟随选区显示。
   */
  touch: boolean
  /** 已解析的配色（system 已换成 light / dark） */
  scheme: 'light' | 'dark'
  slash: SlashStore
  contextMenu: ContextMenuStore
  /** 块菜单项（拖拽柄单击）；返回 null 表示关闭 */
  blockMenu: () => ((ctx: ContextMenuContext) => InkContextMenuItem[]) | null
  /** 选区浮动菜单项；返回 null 表示关闭 */
  selectionMenu: () => ((ctx: ContextMenuContext) => InkContextMenuItem[]) | null
  components: InkwellComponents
  codeBlock: InkCodeBlockOptions
  /** 主题根节点，浮层 portal 到这里以继承 CSS 变量 */
  root: HTMLElement | null
  /** 协作文档（Root 传了 doc 时） */
  doc: InkwellDoc | null
  collab: InkwellCollab | null
}

/** 协作相关的编辑器操作（需要 schema / 编辑器，所以由 Root 提供） */
export interface InkwellCollab {
  doc: InkwellDoc
  /** 恢复到某个版本：先自动保存一个「恢复前」版本，恢复本身可撤销 */
  restoreVersion(id: string): void
  /** 某个版本 → 当前内容的块级差异 */
  diffVersion(id: string): BlockChange[]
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
