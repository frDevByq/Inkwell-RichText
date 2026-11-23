import type { InkwellHandle } from '@inkwell/react'

export type Editor = InkwellHandle['editor']

/** native 可用的命令名（exec 的 command 参数） */
export const COMMANDS = [
  'bold',
  'italic',
  'underline',
  'strike',
  'code',
  'heading1',
  'heading2',
  'heading3',
  'bulletList',
  'orderedList',
  'taskList',
  'undo',
  'redo',
] as const

export type CommandName = (typeof COMMANDS)[number]

/** 执行格式命令；未知命令抛错。返回 Tiptap 命令是否生效 */
export function runCommand(editor: Editor, command: string): boolean {
  const chain = () => editor.chain().focus()
  switch (command) {
    case 'bold':
      return chain().toggleBold().run()
    case 'italic':
      return chain().toggleItalic().run()
    case 'underline':
      return chain().toggleUnderline().run()
    case 'strike':
      return chain().toggleStrike().run()
    case 'code':
      return chain().toggleCode().run()
    case 'heading1':
      return chain().toggleHeading({ level: 1 }).run()
    case 'heading2':
      return chain().toggleHeading({ level: 2 }).run()
    case 'heading3':
      return chain().toggleHeading({ level: 3 }).run()
    case 'bulletList':
      return chain().toggleBulletList().run()
    case 'orderedList':
      return chain().toggleOrderedList().run()
    case 'taskList':
      return chain().toggleTaskList().run()
    // 协作模式下撤销由 Yjs UndoManager 接管（Collaboration 扩展提供 undo / redo 命令）
    case 'undo':
      return chain().undo().run()
    case 'redo':
      return chain().redo().run()
    default:
      throw new Error(`未知命令: ${command}`)
  }
}
