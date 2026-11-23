import type { Editor } from '@tiptap/core'
import { defaultContextMenuItems } from '../menu/items'
import type { ContextMenuContext, InkContextMenuItem } from '../menu/store'

/** 块菜单的 ctx.pos 是块的前位置 */
const blockAt = (editor: Editor, pos: number) => {
  const node = editor.state.doc.nodeAt(pos)
  return node ? { node, pos } : null
}

const siblings = (editor: Editor, pos: number) => {
  const $pos = editor.state.doc.resolve(pos)
  const index = $pos.index()
  const parent = $pos.parent
  return { index, count: parent.childCount, parent }
}

function moveBlock(editor: Editor, pos: number, dir: -1 | 1) {
  const b = blockAt(editor, pos)
  if (!b) return
  const { state } = editor
  const $pos = state.doc.resolve(pos)
  const index = $pos.index()
  const parent = $pos.parent
  const other = parent.maybeChild(index + dir)
  if (!other) return
  const tr = state.tr
  if (dir === 1) {
    // 把下一个块挪到当前块前面
    const nextPos = pos + b.node.nodeSize
    tr.delete(nextPos, nextPos + other.nodeSize).insert(pos, other)
  } else {
    const prevPos = pos - other.nodeSize
    tr.delete(prevPos, pos).insert(prevPos + b.node.nodeSize, other)
  }
  editor.view.dispatch(tr.scrollIntoView())
}

const turnInto = defaultContextMenuItems.find((i) => i.id === 'turnInto')

/** 拖拽柄单击打开的块菜单默认项 */
export const defaultBlockMenuItems: InkContextMenuItem[] = [
  ...(turnInto ? [{ ...turnInto, group: 'turn', hidden: (c: ContextMenuContext) => !blockAt(c.editor, c.pos)?.node.isTextblock }] : []),
  {
    id: 'duplicate',
    title: '创建副本',
    icon: '⧉',
    group: 'edit',
    run: ({ editor, pos }) => {
      const b = blockAt(editor, pos)
      if (!b) return
      // 副本的块 ID 会被视为重复而重新分配
      editor.view.dispatch(editor.state.tr.insert(pos + b.node.nodeSize, b.node.copy(b.node.content)))
    },
  },
  {
    id: 'moveUp',
    title: '上移',
    icon: '↑',
    group: 'edit',
    disabled: ({ editor, pos }) => siblings(editor, pos).index === 0,
    run: ({ editor, pos }) => moveBlock(editor, pos, -1),
  },
  {
    id: 'moveDown',
    title: '下移',
    icon: '↓',
    group: 'edit',
    disabled: ({ editor, pos }) => {
      const s = siblings(editor, pos)
      return s.index >= s.count - 1
    },
    run: ({ editor, pos }) => moveBlock(editor, pos, 1),
  },
  {
    id: 'copyId',
    title: '复制块 ID',
    icon: '#',
    group: 'ref',
    hidden: ({ editor, pos }) => !blockAt(editor, pos)?.node.attrs.id,
    run: async ({ editor, pos }) => {
      const id = blockAt(editor, pos)?.node.attrs.id as string | undefined
      if (id) await navigator.clipboard?.writeText(id).catch(() => {})
    },
  },
  {
    id: 'deleteBlock',
    title: '删除',
    icon: '⌦',
    group: 'danger',
    danger: true,
    run: ({ editor, pos }) => {
      const b = blockAt(editor, pos)
      if (b) editor.chain().focus().deleteRange({ from: pos, to: pos + b.node.nodeSize }).run()
    },
  },
]
