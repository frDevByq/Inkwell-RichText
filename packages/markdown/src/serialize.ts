import type { JSONContent } from '@tiptap/core'
import type {
  BlockContent,
  Code,
  DefinitionContent,
  List,
  ListItem,
  Parent,
  PhrasingContent,
  Root,
  RootContent,
  Table,
  TableCell,
  TableRow,
} from 'mdast'
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive'
import type {} from 'mdast-util-math'
import { BUILTIN_TEXT, type Context, idComment, toDirectiveAttrs } from './context'
import type { Mark } from './highlight'

export interface SerializeOptions {
  /** 输出块 ID 注释（`<!-- @b_xxx -->`），供 Agent 定位块；默认 false */
  ids?: boolean
}

type Flow = RootContent
type JMark = NonNullable<JSONContent['marks']>[number]

const LIST_TYPES = new Set(['bulletList', 'orderedList', 'taskList'])
/** 图片上的临时状态，不进 Markdown */
const IMAGE_TRANSIENT = ['uploading', 'error'] as const

export function serializeDoc(doc: JSONContent, ctx: Context, opts: SerializeOptions = {}): Root {
  const content = [...(doc.content ?? [])]
  // 末尾的空段落是编辑器补的（TrailingNode），不输出
  while (content.length && isEmptyParagraph(content[content.length - 1]!)) content.pop()
  return { type: 'root', children: new Serializer(ctx, opts).blocks(content) }
}

const isEmptyParagraph = (n: JSONContent) => n.type === 'paragraph' && !n.content?.length

const isNbsp = (p: { children: PhrasingContent[] }) => p.children.length === 1 && p.children[0]!.type === 'html' && p.children[0]!.value === '&nbsp;'

const textOf = (n: JSONContent): string => n.text ?? (n.content ?? []).map(textOf).join('')

class Serializer {
  constructor(
    private ctx: Context,
    private opts: SerializeOptions,
  ) {}

  blocks(nodes: JSONContent[]): Flow[] {
    const out: Flow[] = []
    for (const n of nodes) {
      const id = n.attrs?.id as string | undefined
      if (this.opts.ids && id) out.push({ type: 'html', value: idComment(id) })
      out.push(...this.block(n))
    }
    return out
  }

  block(n: JSONContent): Flow[] {
    const a = n.attrs ?? {}
    const meta = this.ctx.byName.get(n.type ?? '')
    switch (n.type) {
      case 'paragraph':
        // 空段落用 &nbsp; 占位，否则会被空行吞掉
        return [{ type: 'paragraph', children: n.content?.length ? this.inline(n.content) : [{ type: 'html', value: '&nbsp;' }] }]
      case 'heading':
        return [{ type: 'heading', depth: Math.min(6, Math.max(1, Number(a.level) || 1)) as 1, children: this.inline(n.content ?? []) }]
      case 'blockquote':
        return [{ type: 'blockquote', children: this.blocks(n.content ?? []) as BlockContent[] }]
      case 'horizontalRule':
        return [{ type: 'thematicBreak' }]
      case 'bulletList':
      case 'orderedList':
      case 'taskList':
        return [this.list(n)]
      case 'codeBlock':
        return [this.code(n)]
      case 'table':
        return [this.table(n)]
      case 'image':
        if (meta) return this.image(n)
        break
      case 'mathBlock':
        if (meta) return [{ type: 'math', value: String(a.latex ?? '') }]
        break
      case 'mermaid':
        if (meta) return [{ type: 'code', lang: 'mermaid', value: String(a.code ?? '') }]
        break
    }
    if (meta && meta.kind === 'block') {
      const attributes = toDirectiveAttrs(meta.attrs, a)
      const name = meta.markdown.directive
      if (meta.content === 'blocks') {
        return [{ type: 'containerDirective', name, attributes, children: this.blocks(n.content ?? []) as BlockContent[] }]
      }
      const children = meta.content === 'inline' ? this.inline(n.content ?? []) : []
      return [{ type: 'leafDirective', name, attributes, children } satisfies LeafDirective]
    }
    // 未知节点：文本块输出为段落，容器展开子块
    if (n.content?.some((c) => c.type === 'text')) return [{ type: 'paragraph', children: this.inline(n.content) }]
    return this.blocks(n.content ?? [])
  }

  list(n: JSONContent): List {
    const task = n.type === 'taskList'
    const items: ListItem[] = (n.content ?? []).map((item) => {
      const [first, ...rest] = item.content ?? []
      const head: Flow[] = first?.type === 'paragraph' ? this.block(first) : first ? this.blocks([first]) : []
      // 列表项 ID 写在首段末尾：- 文本 <!-- @b_x -->（写在开头会被当成 HTML 块）
      const id = item.attrs?.id as string | undefined
      if (this.opts.ids && id) {
        const p = head[0]
        const mark: PhrasingContent = { type: 'html', value: idComment(id) }
        if (p?.type === 'paragraph' && !isNbsp(p)) p.children.push({ type: 'text', value: ' ' }, mark)
        else if (p?.type === 'paragraph') p.children = [mark]
        else head.unshift({ type: 'paragraph', children: [mark] })
      }
      const children = [...head, ...this.blocks(rest)] as (BlockContent | DefinitionContent)[]
      // 段落后面紧跟非列表块（或不从 1 开始的有序列表）时必须空行，否则会被并入段落
      const spread = children.some(
        (c, i) => i > 0 && c.type !== 'html' && !(c.type === 'list' && (!c.ordered || (c.start ?? 1) === 1)),
      )
      return { type: 'listItem', spread, checked: task ? !!item.attrs?.checked : null, children }
    })
    const ordered = n.type === 'orderedList'
    return {
      type: 'list',
      ordered,
      start: ordered ? Number(n.attrs?.start ?? 1) : null,
      spread: items.some((i) => i.spread),
      children: items,
    }
  }

  code(n: JSONContent): Code {
    const a = n.attrs ?? {}
    const meta: string[] = []
    if (a.title) meta.push(`title=${quote(String(a.title))}`)
    if (a.lineNumbers === false) meta.push('lineNumbers=false')
    if (a.theme) meta.push(`theme=${quote(String(a.theme))}`)
    const lang = (a.language as string | null) || (meta.length ? 'text' : null)
    return { type: 'code', lang, meta: meta.length ? meta.join(' ') : null, value: textOf(n) }
  }

  image(n: JSONContent): Flow[] {
    const meta = this.ctx.byName.get('image')!
    const a = n.attrs ?? {}
    const extra = toDirectiveAttrs(meta.attrs, a, ['src', 'alt', 'caption', ...IMAGE_TRANSIENT])
    if (Object.keys(extra).length) {
      return [{ type: 'leafDirective', name: meta.markdown.directive, attributes: toDirectiveAttrs(meta.attrs, a, IMAGE_TRANSIENT), children: [] }]
    }
    return [{ type: 'paragraph', children: [{ type: 'image', url: String(a.src ?? ''), alt: String(a.alt ?? ''), title: a.caption ? String(a.caption) : null }] }]
  }

  // —— 表格：简单表格用 GFM，合并单元格 / 多段落单元格用 directive ——

  table(n: JSONContent): Flow {
    const rows = n.content ?? []
    const cells = rows.map((r) => r.content ?? [])
    const width = cells[0]?.length ?? 0
    const simple =
      width > 0 &&
      cells.every((r, i) => r.length === width && r.every((c) => (i === 0 ? c.type === 'tableHeader' : c.type === 'tableCell'))) &&
      cells.every((r) =>
        r.every((c, col) => {
          const a = c.attrs ?? {}
          const only = c.content?.length === 1 && c.content[0]!.type === 'paragraph'
          const breaks = c.content?.[0]?.content?.some((x) => x.type === 'hardBreak')
          return (a.colspan ?? 1) === 1 && (a.rowspan ?? 1) === 1 && only && !breaks && (a.align ?? null) === (cells[0]![col]!.attrs?.align ?? null)
        }),
      )
    if (simple) {
      const gfm: Table = {
        type: 'table',
        align: cells[0]!.map((c) => (c.attrs?.align as 'left' | 'right' | 'center' | null) ?? null),
        children: cells.map((r) => ({
          type: 'tableRow',
          children: r.map((c) => ({ type: 'tableCell', children: this.inline(c.content![0]!.content ?? []) }) satisfies TableCell),
        })) satisfies TableRow[],
      }
      const widths = cells[0]!.map((c) => (c.attrs?.colwidth as number[] | null)?.[0] ?? '')
      if (widths.every((w) => w === '')) return gfm
      return { type: 'containerDirective', name: 'table', attributes: { widths: widths.join(',') }, children: [gfm] }
    }
    return {
      type: 'containerDirective',
      name: 'table',
      attributes: {},
      children: rows.map(
        (r): ContainerDirective => ({
          type: 'containerDirective',
          name: 'tr',
          attributes: {},
          children: (r.content ?? []).map((c): ContainerDirective => {
            const a = c.attrs ?? {}
            const attributes: Record<string, string> = {}
            if ((a.colspan ?? 1) !== 1) attributes.colspan = String(a.colspan)
            if ((a.rowspan ?? 1) !== 1) attributes.rowspan = String(a.rowspan)
            if (a.align) attributes.align = String(a.align)
            if (Array.isArray(a.colwidth) && a.colwidth.some((w) => w)) attributes.colwidth = a.colwidth.map((w) => w || '').join(',')
            return {
              type: 'containerDirective',
              name: c.type === 'tableHeader' ? 'th' : 'td',
              attributes,
              children: this.blocks(c.content ?? []) as BlockContent[],
            }
          }),
        }),
      ),
    }
  }

  // —— 行内：把 ProseMirror 的扁平 marks 还原成嵌套树 ——

  inline(input: JSONContent[]): PhrasingContent[] {
    const nodes = expelWhitespace(input)
    const root: PhrasingContent[] = []
    const stack: { mark: JMark; node: Parent }[] = []
    const marksOf = (n: JSONContent) => (n.marks ?? []).filter((m) => m.type !== 'code' && this.markNode(m))
    const has = (n: JSONContent | undefined, m: JMark) => !!n && marksOf(n).some((x) => sameMark(x, m))
    nodes.forEach((n, i) => {
      const marks = marksOf(n)
      let keep = 0
      while (keep < stack.length && marks.some((m) => sameMark(m, stack[keep]!.mark))) keep++
      stack.length = keep
      const open = marks.filter((m) => !stack.some((s) => sameMark(s.mark, m)))
      // 覆盖范围更长的样式放外层，嵌套最少
      const run = (m: JMark) => {
        let j = i
        while (has(nodes[j], m)) j++
        return j - i
      }
      open.sort((a, b) => run(b) - run(a))
      for (const m of open) {
        const node = this.markNode(m)!
        ;(stack.length ? (stack[stack.length - 1]!.node.children as PhrasingContent[]) : root).push(node as PhrasingContent)
        stack.push({ mark: m, node })
      }
      const parent = stack.length ? (stack[stack.length - 1]!.node.children as PhrasingContent[]) : root
      const leaf = this.leaf(n)
      if (!leaf) return
      const prev = parent[parent.length - 1]
      if (prev && leaf.type === prev.type && (leaf.type === 'text' || leaf.type === 'inlineCode')) {
        ;(prev as { value: string }).value += (leaf as { value: string }).value
      } else parent.push(leaf)
    })
    return root
  }

  markNode(m: JMark): Parent | null {
    switch (m.type) {
      case 'bold':
        return { type: 'strong', children: [] } as Parent
      case 'italic':
        return { type: 'emphasis', children: [] } as Parent
      case 'strike':
        return { type: 'delete', children: [] } as Parent
      case 'highlight':
        return { type: 'mark', children: [] } satisfies Mark as Parent
      case 'link':
        return { type: 'link', url: String(m.attrs?.href ?? ''), title: (m.attrs?.title as string | null) ?? null, children: [] } as Parent
    }
    const builtin = BUILTIN_TEXT[m.type as keyof typeof BUILTIN_TEXT]
    if (builtin) return { type: 'textDirective', name: builtin, attributes: {}, children: [] } satisfies TextDirective as Parent
    const meta = this.ctx.byName.get(m.type)
    if (meta?.kind === 'mark') {
      return { type: 'textDirective', name: meta.markdown.directive, attributes: toDirectiveAttrs(meta.attrs, m.attrs), children: [] } satisfies TextDirective as Parent
    }
    return null
  }

  leaf(n: JSONContent): PhrasingContent | null {
    if (n.type === 'text') {
      if (!n.text) return null
      return n.marks?.some((m) => m.type === 'code') ? { type: 'inlineCode', value: n.text } : { type: 'text', value: n.text }
    }
    if (n.type === 'hardBreak') return { type: 'break' }
    const meta = this.ctx.byName.get(n.type ?? '')
    if (n.type === 'mathInline' && meta) return { type: 'inlineMath', value: String(n.attrs?.latex ?? '') }
    if (meta?.kind === 'inline') {
      return { type: 'textDirective', name: meta.markdown.directive, attributes: toDirectiveAttrs(meta.attrs, n.attrs), children: [] }
    }
    return n.text ? { type: 'text', value: n.text } : null
  }
}

/** 强调类样式首尾的空白移到样式外（`**粗 **后` 不合法，只能编码成实体），视觉上无差别 */
const ATTENTION = new Set(['bold', 'italic', 'strike', 'highlight'])
function expelWhitespace(nodes: JSONContent[]): JSONContent[] {
  const has = (n: JSONContent | undefined, m: JMark) => !!n?.marks?.some((x) => sameMark(x, m))
  return nodes.flatMap((n, i) => {
    if (n.type !== 'text' || !n.text || !n.marks?.some((m) => ATTENTION.has(m.type))) return [n]
    const [, lead = '', body = '', trail = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(n.text) ?? []
    if (!body || (!lead && !trail)) return [n]
    const keep = (other: JSONContent | undefined) => n.marks!.filter((m) => !ATTENTION.has(m.type) || has(other, m))
    const part = (text: string, marks: JMark[]): JSONContent[] => (text ? [{ type: 'text', text, marks }] : [])
    return [...part(lead, keep(nodes[i - 1])), { ...n, text: body }, ...part(trail, keep(nodes[i + 1]))]
  })
}

function sameMark(a: JMark, b: JMark) {
  return a.type === b.type && JSON.stringify(a.attrs ?? {}) === JSON.stringify(b.attrs ?? {})
}

const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

