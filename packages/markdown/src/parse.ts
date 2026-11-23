import { normalizeAttrs } from '@inkwell/core'
import type { JSONContent } from '@tiptap/core'
import type { Definition, List, Nodes, Paragraph, PhrasingContent, Root, RootContent, Table } from 'mdast'
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive'
import type {} from 'mdast-util-math'
import { BUILTIN_TEXT, type Context, ID_COMMENT } from './context'

type JMark = NonNullable<JSONContent['marks']>[number]

const TEXT_BUILTIN = Object.fromEntries(Object.entries(BUILTIN_TEXT).map(([k, v]) => [v, k])) as Record<string, string>

export interface ParseResult {
  doc: JSONContent
  /** YAML frontmatter 原文（不含 `---`） */
  frontmatter?: string
}

export function parseRoot(root: Root, source: string, ctx: Context): ParseResult {
  const p = new Parser(ctx, source)
  let frontmatter: string | undefined
  root.children = root.children.filter((c) => {
    if (c.type === 'yaml') {
      frontmatter ??= c.value
      return false
    }
    if (c.type === 'definition') {
      p.defs.set(c.identifier, c)
      return false
    }
    return true
  })
  const content = p.blocks(root.children)
  return { doc: { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }, frontmatter }
}

/** 软换行：中日韩字符之间直接拼接，其余变空格 */
const CJK = '\\u2e80-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef'
const softBreak = (s: string) =>
  s.includes('\n') ? s.replace(new RegExp(`([${CJK}])[ \\t]*\\n[ \\t]*(?=[${CJK}])`, 'g'), '$1').replace(/[ \t]*\n[ \t]*/g, ' ') : s

class Parser {
  defs = new Map<string, Definition>()
  constructor(
    private ctx: Context,
    private source: string,
  ) {}

  private has = (name: string) => !!this.ctx.schema.nodes[name]
  private hasMark = (name: string) => !!this.ctx.schema.marks[name]

  /** 未识别的语法原样保留为文本 */
  private raw(n: Nodes): string {
    const s = n.position?.start.offset
    const e = n.position?.end.offset
    return s != null && e != null ? this.source.slice(s, e) : ''
  }

  blocks(children: RootContent[]): JSONContent[] {
    const out: JSONContent[] = []
    let pending: string | undefined
    for (const c of children) {
      if (c.type === 'html') {
        const m = ID_COMMENT.exec(c.value.trim())
        if (m) {
          pending = m[1]
          continue
        }
      }
      const nodes = this.block(c)
      if (pending && nodes[0]) {
        nodes[0].attrs = { ...nodes[0].attrs, id: pending }
        pending = undefined
      }
      out.push(...nodes)
    }
    return out
  }

  block(n: RootContent): JSONContent[] {
    switch (n.type) {
      case 'paragraph':
        return this.paragraph(n)
      case 'heading':
        return [{ type: 'heading', attrs: { level: n.depth }, content: this.inline(n.children) }]
      case 'thematicBreak':
        return [{ type: 'horizontalRule' }]
      case 'blockquote': {
        const content = this.blocks(n.children)
        return [{ type: 'blockquote', content: content.length ? content : [{ type: 'paragraph' }] }]
      }
      case 'list':
        return [this.list(n)]
      case 'code':
        if (n.lang === 'mermaid' && this.ctx.byName.has('mermaid')) return [{ type: 'mermaid', attrs: { code: n.value } }]
        return [
          {
            type: 'codeBlock',
            attrs: { language: n.lang ?? null, ...parseMeta(n.meta) },
            content: n.value ? [{ type: 'text', text: n.value }] : undefined,
          },
        ]
      case 'math':
        if (this.ctx.byName.has('mathBlock')) return [{ type: 'mathBlock', attrs: { latex: n.value } }]
        return [{ type: 'codeBlock', attrs: { language: 'latex' }, content: n.value ? [{ type: 'text', text: n.value }] : undefined }]
      case 'table':
        return [this.gfmTable(n)]
      case 'containerDirective':
      case 'leafDirective':
        return this.directive(n)
      case 'html':
        return [{ type: 'paragraph', content: [{ type: 'text', text: n.value }] }]
      case 'footnoteDefinition':
        return this.blocks(n.children)
      default:
        return []
    }
  }

  paragraph(n: Paragraph): JSONContent[] {
    const kids = n.children
    if (kids.length === 1 && kids[0]!.type === 'text' && kids[0]!.value === '\u00a0') return [{ type: 'paragraph' }]
    // 图片是块级元素：从段落里拆出来
    if (!this.has('image') || !kids.some((k) => k.type === 'image' || k.type === 'imageReference')) {
      const content = this.inline(kids)
      return [{ type: 'paragraph', content: content.length ? content : undefined }]
    }
    const out: JSONContent[] = []
    let buf: PhrasingContent[] = []
    const flush = () => {
      const content = this.inline(buf)
      if (content.some((c) => c.type !== 'text' || c.text!.trim())) out.push({ type: 'paragraph', content })
      buf = []
    }
    for (const k of kids) {
      const img = k.type === 'image' ? k : k.type === 'imageReference' ? this.resolveImage(k.identifier, k.alt) : null
      if (!img) {
        buf.push(k)
        continue
      }
      flush()
      out.push({ type: 'image', attrs: { src: img.url, alt: img.alt ?? '', caption: img.title ?? '' } })
    }
    flush()
    return out
  }

  private resolveImage(id: string, alt?: string | null) {
    const d = this.defs.get(id)
    return d ? { url: d.url, alt: alt ?? '', title: d.title } : null
  }

  list(n: List): JSONContent {
    const task = n.children.some((i) => i.checked != null) && this.has('taskList')
    const itemType = task ? 'taskItem' : 'listItem'
    const items = n.children.map((item): JSONContent => {
      let id: string | undefined
      const [first] = item.children
      // - 文本 <!-- @b_x -->；空项时注释独占首行，被解析成 HTML 块
      if (first?.type === 'paragraph') {
        const last = first.children[first.children.length - 1]
        const m = last?.type === 'html' ? ID_COMMENT.exec(last.value.trim()) : null
        if (m) {
          id = m[1]
          first.children.pop()
          const t = first.children[first.children.length - 1]
          if (t?.type === 'text') t.value = t.value.replace(/\s+$/, '')
          if (!first.children.length) item.children.shift()
        }
      } else if (first?.type === 'html') {
        const m = ID_COMMENT.exec(first.value.trim())
        if (m) {
          id = m[1]
          item.children.shift()
        }
      }
      const content = this.blocks(item.children)
      if (content[0]?.type !== 'paragraph') content.unshift({ type: 'paragraph' })
      const attrs: Record<string, unknown> = {}
      if (id) attrs.id = id
      if (task) attrs.checked = !!item.checked
      return { type: itemType, attrs, content }
    })
    if (task) return { type: 'taskList', content: items }
    if (n.ordered) return { type: 'orderedList', attrs: { start: n.start ?? 1 }, content: items }
    return { type: 'bulletList', content: items }
  }

  gfmTable(n: Table, widths?: (number | null)[]): JSONContent {
    return {
      type: 'table',
      content: n.children.map((row, r) => ({
        type: 'tableRow',
        content: row.children.map((cell, col) => {
          const content = this.inline(cell.children)
          const w = widths?.[col]
          return {
            type: r === 0 ? 'tableHeader' : 'tableCell',
            attrs: { align: n.align?.[col] ?? null, colwidth: w ? [w] : null },
            content: [{ type: 'paragraph', content: content.length ? content : undefined }],
          }
        }),
      })),
    }
  }

  directive(n: ContainerDirective | LeafDirective): JSONContent[] {
    const attrs = n.attributes ?? {}
    if (n.type === 'containerDirective' && n.name === 'table' && this.has('table')) return this.directiveTable(n)
    const meta = this.ctx.flow.get(n.name)
    if (!meta) {
      // 导出时附带的评论副本（权威数据在 Y 文档里）：导入时忽略
      if (n.type === 'containerDirective' && n.name === 'comments') return []
      // 未知的容器展开内容；未知的叶子保留原文
      if (n.type === 'containerDirective') return this.blocks(n.children.filter((c) => !isLabel(c)))
      return [{ type: 'paragraph', content: [{ type: 'text', text: this.raw(n) }] }]
    }
    const node: JSONContent = { type: meta.name, attrs: normalizeAttrs(meta.attrs, attrs) }
    if (meta.content === 'blocks') {
      const content = n.type === 'containerDirective' ? this.blocks(n.children.filter((c) => !isLabel(c))) : [{ type: 'paragraph', content: this.inline(n.children) }]
      node.content = content.length ? content : [{ type: 'paragraph' }]
    } else if (meta.content === 'inline') {
      const kids = n.type === 'leafDirective' ? n.children : n.children.flatMap((c) => (c.type === 'paragraph' && !isLabel(c) ? c.children : []))
      const content = this.inline(kids)
      if (content.length) node.content = content
    }
    return [node]
  }

  directiveTable(n: ContainerDirective): JSONContent[] {
    const gfm = n.children.find((c): c is Table => c.type === 'table')
    if (gfm) {
      const widths = String(n.attributes?.widths ?? '')
        .split(',')
        .map((w) => (Number(w) > 0 ? Number(w) : null))
      return [this.gfmTable(gfm, widths)]
    }
    const rows = n.children.filter((c): c is ContainerDirective => c.type === 'containerDirective' && c.name === 'tr')
    if (!rows.length) return []
    return [
      {
        type: 'table',
        content: rows.map((row) => ({
          type: 'tableRow',
          content: row.children
            .filter((c): c is ContainerDirective => c.type === 'containerDirective' && (c.name === 'td' || c.name === 'th'))
            .map((cell) => {
              const a = cell.attributes ?? {}
              const content = this.blocks(cell.children.filter((c) => !isLabel(c)))
              const colwidth = a.colwidth ? a.colwidth.split(',').map((w) => Number(w) || 0) : null
              return {
                type: cell.name === 'th' ? 'tableHeader' : 'tableCell',
                attrs: {
                  colspan: Number(a.colspan) || 1,
                  rowspan: Number(a.rowspan) || 1,
                  align: a.align || null,
                  colwidth: colwidth?.some((w) => w) ? colwidth : null,
                },
                content: content.length ? content : [{ type: 'paragraph' }],
              }
            }),
        })),
      },
    ]
  }

  inline(children: PhrasingContent[], marks: JMark[] = []): JSONContent[] {
    return mergeText(this.inlineRaw(children, marks))
  }

  private inlineRaw(children: PhrasingContent[], marks: JMark[]): JSONContent[] {
    const out: JSONContent[] = []
    const text = (t: string, m = marks) => {
      if (!t) return
      out.push(m.length ? { type: 'text', text: t, marks: m } : { type: 'text', text: t })
    }
    const wrap = (name: string, kids: PhrasingContent[], attrs?: Record<string, unknown>) => {
      const next = this.hasMark(name) ? [...marks, attrs ? { type: name, attrs } : { type: name }] : marks
      out.push(...this.inline(kids, next))
    }
    for (const c of children) {
      switch (c.type) {
        case 'text':
          text(softBreak(c.value))
          break
        case 'strong':
          wrap('bold', c.children)
          break
        case 'emphasis':
          wrap('italic', c.children)
          break
        case 'delete':
          wrap('strike', c.children)
          break
        case 'mark':
          wrap('highlight', c.children)
          break
        case 'inlineCode':
          text(c.value, this.hasMark('code') ? [...marks, { type: 'code' }] : marks)
          break
        case 'link':
          wrap('link', c.children, { href: c.url, title: c.title ?? null })
          break
        case 'linkReference': {
          const d = this.defs.get(c.identifier)
          if (d) wrap('link', c.children, { href: d.url, title: d.title ?? null })
          else text(this.raw(c))
          break
        }
        case 'break':
          out.push({ type: 'hardBreak', marks: marks.length ? marks : undefined })
          break
        case 'inlineMath':
          if (this.ctx.byName.has('mathInline')) out.push({ type: 'mathInline', attrs: { latex: c.value } })
          else text(`$${c.value}$`)
          break
        case 'image':
          // 行内图片（标题、表格里）降级为链接
          wrap('link', [{ type: 'text', value: c.alt || c.url }], { href: c.url, title: c.title ?? null })
          break
        case 'imageReference':
          text(this.raw(c))
          break
        case 'textDirective':
          this.textDirective(c, marks, out)
          break
        case 'html':
          text(c.value)
          break
        case 'footnoteReference':
          text(`[^${c.identifier}]`)
          break
      }
    }
    return out
  }

  textDirective(c: TextDirective, marks: JMark[], out: JSONContent[]) {
    const builtin = TEXT_BUILTIN[c.name]
    if (builtin && this.hasMark(builtin)) {
      out.push(...this.inline(c.children, [...marks, { type: builtin }]))
      return
    }
    const meta = this.ctx.text.get(c.name)
    const attrs = normalizeAttrs(meta?.attrs ?? {}, c.attributes ?? {})
    if (meta?.kind === 'mark') out.push(...this.inline(c.children, [...marks, { type: meta.name, attrs }]))
    else if (meta?.kind === 'inline') out.push({ type: meta.name, attrs })
    else {
      const t = this.raw(c)
      if (t) out.push(marks.length ? { type: 'text', text: t, marks } : { type: 'text', text: t })
    }
  }
}

/** 合并相邻、样式相同的文本节点 */
function mergeText(nodes: JSONContent[]): JSONContent[] {
  const out: JSONContent[] = []
  for (const n of nodes) {
    const prev = out[out.length - 1]
    if (prev && prev.type === 'text' && n.type === 'text' && JSON.stringify(prev.marks ?? []) === JSON.stringify(n.marks ?? [])) {
      out[out.length - 1] = { ...prev, text: prev.text! + n.text! }
    } else out.push(n)
  }
  return out
}

const isLabel = (c: RootContent) => c.type === 'paragraph' && !!(c.data as { directiveLabel?: boolean } | undefined)?.directiveLabel

/** 代码块 info string 里的属性：title="a.ts" lineNumbers=false */
function parseMeta(meta: string | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (!meta) return out
  for (const m of meta.matchAll(/(\w+)=(?:"((?:[^"\\]|\\.)*)"|(\S+))/g)) {
    const v = m[2] != null ? m[2].replace(/\\(.)/g, '$1') : m[3]!
    if (m[1] === 'title') out.title = v
    else if (m[1] === 'theme') out.theme = v
    else if (m[1] === 'lineNumbers') out.lineNumbers = v !== 'false'
  }
  return out
}
