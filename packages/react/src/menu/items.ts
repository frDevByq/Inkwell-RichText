import type { Editor } from '@tiptap/core'
import type { ReactNode } from 'react'
import type { ContextMenuContext, InkContextMenuItem } from './store'

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
/** 'Mod-Shift-x' → ⌘⇧X / Ctrl+Shift+X */
export function formatShortcut(keys: string): string {
  const parts = keys.split('-')
  const key = parts.pop()!.toUpperCase()
  const map: Record<string, [string, string]> = {
    Mod: ['⌘', 'Ctrl'],
    Shift: ['⇧', 'Shift'],
    Alt: ['⌥', 'Alt'],
    Ctrl: ['⌃', 'Ctrl'],
  }
  const mods = parts.map((p) => map[p]?.[mac ? 0 : 1] ?? p)
  return mac ? [...mods, key].join('') : [...mods, key].join('+')
}

const empty = (c: ContextMenuContext) => c.empty
const readonly = (c: ContextMenuContext) => !c.editor.isEditable
const has = (editor: Editor, name: string) => editor.schema.marks[name] != null || editor.schema.nodes[name] != null

/** 剪贴板操作必须在用户手势内同步执行；编辑器保持着焦点和选区，PM 自己的 copy/cut 处理器会序列化内容 */
const exec = (cmd: 'copy' | 'cut') => () => {
  document.execCommand(cmd)
}

async function paste({ editor }: ContextMenuContext) {
  const view = editor.view
  try {
    if (navigator.clipboard.read) {
      for (const item of await navigator.clipboard.read()) {
        if (item.types.includes('text/html')) {
          view.pasteHTML(await (await item.getType('text/html')).text())
          return
        }
        if (item.types.includes('text/plain')) {
          view.pasteText(await (await item.getType('text/plain')).text())
          return
        }
      }
      return
    }
    view.pasteText(await navigator.clipboard.readText())
  } catch {
    // 权限被拒或不支持：静默失败，用户仍可用快捷键粘贴
  }
}

export const mark = (name: string, title: string, icon: ReactNode, keys: string): InkContextMenuItem => ({
  id: name,
  title,
  icon,
  shortcut: formatShortcut(keys),
  hidden: (c) => !has(c.editor, name),
  checked: (c) => c.editor.isActive(name),
  run: (c) => {
    c.editor.chain().focus().toggleMark(name).run()
  },
})

type Chain = ReturnType<Editor['chain']>
const block = (
  id: string,
  title: string,
  icon: string,
  fn: (c: Chain) => Chain,
  active: (e: Editor) => boolean,
): InkContextMenuItem => ({
  id,
  title,
  icon,
  checked: (c) => active(c.editor),
  run: (c) => {
    fn(c.editor.chain().focus()).run()
  },
})

const tableCmd = (id: string, title: string, icon: string, fn: (c: Chain) => Chain, group = 'row'): InkContextMenuItem => ({
  id,
  title,
  icon,
  group,
  disabled: (c) => !fn(c.editor.can().chain()).run(),
  run: (c) => {
    fn(c.editor.chain().focus()).run()
  },
})

export const defaultContextMenuItems: InkContextMenuItem[] = [
  { id: 'cut', title: '剪切', icon: '✂', shortcut: formatShortcut('Mod-x'), group: 'clipboard', hidden: (c) => empty(c) || readonly(c), run: exec('cut') },
  { id: 'copy', title: '复制', icon: '⧉', shortcut: formatShortcut('Mod-c'), group: 'clipboard', hidden: empty, run: exec('copy') },
  {
    id: 'paste',
    title: '粘贴',
    icon: '⎘',
    shortcut: formatShortcut('Mod-v'),
    group: 'clipboard',
    hidden: readonly,
    disabled: () => typeof navigator === 'undefined' || !navigator.clipboard,
    run: paste,
  },
  {
    id: 'format',
    title: '文本格式',
    icon: 'Aa',
    group: 'edit',
    hidden: (c) => empty(c) || readonly(c),
    children: [
      mark('bold', '加粗', 'B', 'Mod-b'),
      mark('italic', '斜体', 'I', 'Mod-i'),
      mark('underline', '下划线', 'U', 'Mod-u'),
      mark('strike', '删除线', 'S', 'Mod-Shift-s'),
      mark('code', '行内代码', '`', 'Mod-e'),
      mark('highlight', '高亮', '▮', 'Mod-Shift-h'),
      {
        id: 'clear',
        title: '清除格式',
        icon: '⌫',
        group: 'clear',
        run: (c) => {
          c.editor.chain().focus().unsetAllMarks().run()
        },
      },
    ],
  },
  {
    id: 'comment',
    title: '添加评论',
    icon: '✎',
    shortcut: formatShortcut('Mod-Alt-m'),
    group: 'edit',
    // 只读时也可以评论；没有协作文档时没有这个命令
    hidden: (c) => empty(c) || !('startComment' in c.editor.commands),
    run: (c) => {
      c.editor.commands.startComment()
    },
  },
  {
    id: 'turnInto',
    title: '转换为',
    icon: '⇄',
    group: 'edit',
    hidden: readonly,
    children: [
      block('paragraph', '正文', '¶', (c) => c.setParagraph(), (e) => e.isActive('paragraph')),
      block('h1', '一级标题', 'H1', (c) => c.setHeading({ level: 1 }), (e) => e.isActive('heading', { level: 1 })),
      block('h2', '二级标题', 'H2', (c) => c.setHeading({ level: 2 }), (e) => e.isActive('heading', { level: 2 })),
      block('h3', '三级标题', 'H3', (c) => c.setHeading({ level: 3 }), (e) => e.isActive('heading', { level: 3 })),
      block('bullet', '无序列表', '•', (c) => c.toggleBulletList(), (e) => e.isActive('bulletList')),
      block('ordered', '有序列表', '1.', (c) => c.toggleOrderedList(), (e) => e.isActive('orderedList')),
      block('task', '待办', '☐', (c) => c.toggleTaskList(), (e) => e.isActive('taskList')),
      block('quote', '引用', '❝', (c) => c.toggleBlockquote(), (e) => e.isActive('blockquote')),
      { ...block('callout', '提示框', 'ℹ', (c) => c.wrapIn('callout'), (e) => e.isActive('callout')), hidden: (c) => !has(c.editor, 'callout') },
      block('code', '代码块', '</>', (c) => c.toggleCodeBlock(), (e) => e.isActive('codeBlock')),
    ],
  },
  {
    id: 'table',
    title: '表格',
    icon: '▦',
    group: 'table',
    hidden: (c) => readonly(c) || !c.editor.isActive('table'),
    children: [
      tableCmd('addRowBefore', '上方插入行', '↥', (c) => c.addRowBefore()),
      tableCmd('addRowAfter', '下方插入行', '↧', (c) => c.addRowAfter()),
      tableCmd('addColumnBefore', '左侧插入列', '↤', (c) => c.addColumnBefore(), 'col'),
      tableCmd('addColumnAfter', '右侧插入列', '↦', (c) => c.addColumnAfter(), 'col'),
      tableCmd('mergeCells', '合并单元格', '⊞', (c) => c.mergeCells(), 'cell'),
      tableCmd('splitCell', '拆分单元格', '⊟', (c) => c.splitCell(), 'cell'),
      tableCmd('toggleHeaderRow', '切换标题行', '▤', (c) => c.toggleHeaderRow(), 'header'),
      tableCmd('toggleHeaderColumn', '切换标题列', '▥', (c) => c.toggleHeaderColumn(), 'header'),
      { ...tableCmd('deleteRow', '删除行', '⌫', (c) => c.deleteRow(), 'delete'), danger: true },
      { ...tableCmd('deleteColumn', '删除列', '⌫', (c) => c.deleteColumn(), 'delete'), danger: true },
      { ...tableCmd('deleteTable', '删除表格', '⌦', (c) => c.deleteTable(), 'delete'), danger: true },
    ],
  },
  {
    id: 'selectAll',
    title: '全选',
    icon: '⬚',
    shortcut: formatShortcut('Mod-a'),
    group: 'select',
    run: (c) => {
      c.editor.chain().focus().selectAll().run()
    },
  },
  {
    id: 'delete',
    title: '删除',
    icon: '⌦',
    group: 'danger',
    danger: true,
    hidden: (c) => empty(c) || readonly(c),
    run: (c) => {
      c.editor.chain().focus().deleteSelection().run()
    },
  },
]
