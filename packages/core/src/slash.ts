import type { Editor, Range } from '@tiptap/core'
import { match } from 'pinyin-pro'

export interface SlashContext {
  editor: Editor
  /** 斜杠及查询文本所在范围，执行时通常先删除 */
  range: Range
}

export interface SlashCommand<Icon = unknown> {
  id: string
  title: string
  description?: string
  icon?: Icon
  /** 菜单右侧的提示，默认命令里是对应的 Markdown 快捷输入 */
  shortcut?: string
  /** 额外检索词（英文、拼音缩写等） */
  keywords?: string[]
  group?: string
  run: (ctx: SlashContext) => void
}

const block = (fn: (c: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) =>
  ({ editor, range }: SlashContext) => {
    fn(editor.chain().focus().deleteRange(range)).run()
  }

export const defaultSlashCommands: SlashCommand<string>[] = [
  { id: 'paragraph', title: '正文', icon: '¶', group: '基础', keywords: ['text', 'p'], run: block((c) => c.setParagraph()) },
  { id: 'h1', shortcut: '#', title: '一级标题', icon: 'H1', group: '基础', keywords: ['h1', 'heading'], run: block((c) => c.setHeading({ level: 1 })) },
  { id: 'h2', shortcut: '##', title: '二级标题', icon: 'H2', group: '基础', keywords: ['h2', 'heading'], run: block((c) => c.setHeading({ level: 2 })) },
  { id: 'h3', shortcut: '###', title: '三级标题', icon: 'H3', group: '基础', keywords: ['h3', 'heading'], run: block((c) => c.setHeading({ level: 3 })) },
  { id: 'bullet', shortcut: '-', title: '无序列表', icon: '•', group: '列表', keywords: ['ul', 'list', 'bullet'], run: block((c) => c.toggleBulletList()) },
  { id: 'ordered', shortcut: '1.', title: '有序列表', icon: '1.', group: '列表', keywords: ['ol', 'list', 'ordered'], run: block((c) => c.toggleOrderedList()) },
  { id: 'task', shortcut: '[]', title: '待办', icon: '☐', group: '列表', keywords: ['todo', 'task', 'checkbox'], run: block((c) => c.toggleTaskList()) },
  { id: 'quote', shortcut: '>', title: '引用', icon: '❝', group: '块', keywords: ['quote', 'blockquote'], run: block((c) => c.toggleBlockquote()) },
  { id: 'code', shortcut: '```', title: '代码块', icon: '</>', group: '块', keywords: ['code', 'pre'], run: block((c) => c.toggleCodeBlock()) },
  { id: 'table', title: '表格', icon: '▦', group: '块', keywords: ['table', 'biaoge', 'grid'], run: block((c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })) },
  { id: 'divider', shortcut: '---', title: '分割线', icon: '—', group: '块', keywords: ['hr', 'divider', 'line'], run: block((c) => c.setHorizontalRule()) },
]

function score(cmd: SlashCommand<unknown>, q: string): number {
  const title = cmd.title.toLowerCase()
  if (title === q) return 100
  if (title.startsWith(q)) return 80
  const kw = cmd.keywords?.map((k) => k.toLowerCase()) ?? []
  if (kw.some((k) => k === q)) return 75
  if (kw.some((k) => k.startsWith(q))) return 60
  // 全拼 / 首字母 / 混合
  const m = match(cmd.title, q)
  if (m) return m[0] === 0 ? 55 : 45
  if (title.includes(q) || cmd.id.includes(q)) return 30
  return 0
}

/** 按相关度排序；相关度相同时最近使用的在前，其余保持声明顺序 */
export function filterSlashCommands<I>(
  commands: SlashCommand<I>[],
  query: string,
  recent: readonly string[] = [],
): SlashCommand<I>[] {
  const q = query.trim().toLowerCase()
  const rank = (id: string) => {
    const i = recent.indexOf(id)
    return i < 0 ? Infinity : i
  }
  return commands
    .map((c, i) => ({ c, i, s: q ? score(c, q) : 1 }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || rank(a.c.id) - rank(b.c.id) || a.i - b.i)
    .map((x) => x.c)
}
