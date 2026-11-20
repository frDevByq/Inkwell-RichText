import type { Extensions } from '@tiptap/core'
import Highlight from '@tiptap/extension-highlight'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import Subscript from '@tiptap/extension-subscript'
import Superscript from '@tiptap/extension-superscript'
import { Placeholder } from '@tiptap/extensions'
import StarterKit from '@tiptap/starter-kit'
import type { ResolvedMotion } from '../motion'
import { InkFlip } from './flip'
import { InkTyping } from './typing'

export interface InkwellKitOptions {
  /** 读取当前动效配置（用函数，修改 props 时不必重建编辑器） */
  getMotion: () => ResolvedMotion
  placeholder?: string
}

/** 基础块、行内格式、Markdown 快捷输入（Tiptap 自带的输入规则）、FLIP 与输入动画 */
export function inkwellKit({ getMotion, placeholder = '输入 / 唤起菜单' }: InkwellKitOptions): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      link: { openOnClick: false, autolink: true },
      dropcursor: { color: 'var(--ink-accent)', width: 2 },
    }),
    Highlight,
    Subscript,
    Superscript,
    TaskList,
    TaskItem.configure({ nested: true }),
    Placeholder.configure({ placeholder }),
    InkFlip.configure({ getMotion }),
    InkTyping.configure({ getMotion }),
  ]
}
