import type { ReactNode } from 'react'
import { formatShortcut, mark } from './items'
import type { InkContextMenuItem } from './store'

const icon = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
)

/** 选区菜单里的格式项：只读时隐藏（会修改内容），schema 里没有的 mark 自动隐藏（继承自 mark） */
const fmt = (name: string, title: string, glyph: ReactNode, keys: string): InkContextMenuItem => {
  const item = mark(name, title, glyph, keys)
  return {
    ...item,
    group: 'format',
    hidden: (c) => !c.editor.isEditable || (item.hidden?.(c) ?? false),
  }
}

/**
 * 选区浮动菜单的默认项：加粗、斜体、下划线、删除线、行内代码、高亮，
 * 有协作文档（startComment 命令）时追加评论。图标为内联 SVG，勾选态表示当前选区已应用该格式。
 */
export const defaultSelectionMenuItems: InkContextMenuItem[] = [
  fmt(
    'bold',
    '加粗',
    icon(<path d="M6 4h8a4 4 0 0 1 0 8H6zM6 12h9a4 4 0 0 1 0 8H6z" />),
    'Mod-b',
  ),
  fmt(
    'italic',
    '斜体',
    icon(<path d="M19 4h-9M14 20H5M15 4 9 20" />),
    'Mod-i',
  ),
  fmt(
    'underline',
    '下划线',
    icon(<path d="M6 4v6a6 6 0 0 0 12 0V4M4 20h16" />),
    'Mod-u',
  ),
  fmt(
    'strike',
    '删除线',
    icon(<path d="M16 4H9a3 3 0 0 0-3 3c0 1.5 1 2.5 3 3M8 12h8M14 12c2 1 3 2 3 4a4 4 0 0 1-4 4H6" />),
    'Mod-Shift-s',
  ),
  fmt(
    'code',
    '行内代码',
    icon(<path d="m16 18 6-6-6-6M8 6l-6 6 6 6" />),
    'Mod-e',
  ),
  fmt(
    'highlight',
    '高亮',
    icon(<path d="m9 11-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />),
    'Mod-Shift-h',
  ),
  {
    id: 'comment',
    title: '添加评论',
    icon: icon(<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />),
    shortcut: formatShortcut('Mod-Alt-m'),
    group: 'comment',
    // 只读时也可以评论；没有协作文档时没有这个命令
    hidden: (c) => !('startComment' in c.editor.commands),
    run: (c) => {
      c.editor.commands.startComment()
    },
  },
]
