import type { ResolvedMotion } from '@inkwell/core'
import type { Editor } from '@tiptap/core'
import { type ComponentType, createContext, useContext, useSyncExternalStore } from 'react'
import type { SlashStore } from './slash/store'

export interface InkwellComponents {
  SlashMenu?: ComponentType | null
}

export interface InkwellContextValue {
  editor: Editor
  motion: ResolvedMotion
  slash: SlashStore
  components: InkwellComponents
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
