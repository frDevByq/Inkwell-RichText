import type { Extensions, NodeViewRenderer } from '@tiptap/core'
import Highlight from '@tiptap/extension-highlight'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import Subscript from '@tiptap/extension-subscript'
import Superscript from '@tiptap/extension-superscript'
import { Placeholder } from '@tiptap/extensions'
import { TableKit } from '@tiptap/extension-table'
import StarterKit from '@tiptap/starter-kit'
import { common, createLowlight } from 'lowlight'
import type { ResolvedMotion } from '../motion'
import { InkAtomSelection } from './atomSelection'
import { BlockIdExtension } from './blockId'
import { InkCodeBlock } from './codeBlock'
import { InkFlip } from './flip'
import { InkTyping } from './typing'

export interface InkwellKitOptions {
  /** 读取当前动效配置（用函数，修改 props 时不必重建编辑器） */
  getMotion: () => ResolvedMotion
  placeholder?: string
  /** 代码块高亮用的 lowlight 实例；默认注册 highlight.js 的 common 语言集 */
  lowlight?: ReturnType<typeof createLowlight>
  /** 代码块 NodeView（React 层注入） */
  codeBlockView?: NodeViewRenderer
  /** 内置撤销历史；协作模式下由 Yjs 的撤销管理器接管，需关闭 */
  history?: boolean
}

/** 基础块、表格、块 ID、行内格式、Markdown 快捷输入（Tiptap 自带的输入规则）、FLIP 与输入动画 */
export function inkwellKit({
  getMotion,
  placeholder = '输入 / 唤起菜单',
  lowlight,
  codeBlockView,
  history = true,
}: InkwellKitOptions): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      link: { openOnClick: false, autolink: true },
      dropcursor: { color: 'var(--ink-accent)', width: 2 },
      codeBlock: false,
      ...(history ? {} : { undoRedo: false as const }),
    }),
    InkCodeBlock.configure({
      lowlight: lowlight ?? createLowlight(common),
      enableTabIndentation: true,
      tabSize: 2,
      nodeView: codeBlockView ?? null,
    }),
    Highlight,
    Subscript,
    Superscript,
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: true, cellMinWidth: 64, lastColumnResizable: false } }),
    Placeholder.configure({ placeholder, includeChildren: false }),
    BlockIdExtension,
    InkAtomSelection,
    InkFlip.configure({ getMotion }),
    InkTyping.configure({ getMotion }),
  ]
}
