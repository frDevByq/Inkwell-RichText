import {
  type Editor,
  type InputRule,
  Mark,
  type MarkConfig,
  markInputRule,
  Node,
  type NodeConfig,
  nodeInputRule,
  type NodeViewRenderer,
  textblockTypeInputRule,
  wrappingInputRule,
} from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { SlashCommand, SlashContext } from './slash'

// —— 属性 ——

export type AttrSpec =
  | { type: 'string'; default?: string; options?: readonly string[]; description?: string }
  | { type: 'number'; default?: number; min?: number; max?: number; step?: number; description?: string }
  | { type: 'boolean'; default?: boolean; description?: string }
  | { type: 'json'; default?: unknown; description?: string }

export type AttrsSpec = Record<string, AttrSpec>

type AttrValue<S extends AttrSpec> = S extends { type: 'string'; options: readonly (infer O)[] }
  ? O
  : S extends { type: 'string' }
    ? string
    : S extends { type: 'number' }
      ? number
      : S extends { type: 'boolean' }
        ? boolean
        : unknown

export type AttrValues<A extends AttrsSpec> = { [K in keyof A]: AttrValue<A[K]> }

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)

export function defaultOf(spec: AttrSpec): unknown {
  if (spec.default !== undefined) return spec.default
  switch (spec.type) {
    case 'string':
      return spec.options?.[0] ?? ''
    case 'number':
      return spec.min ?? 0
    case 'boolean':
      return false
    default:
      return null
  }
}

/** 按声明把任意值规整为合法属性值（类型转换、数值夹取、枚举校验）；未知键丢弃 */
export function normalizeAttrs<A extends AttrsSpec>(spec: A, values: Record<string, unknown>): Partial<AttrValues<A>> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(values)) {
    const s = spec[k]
    if (!s) continue
    out[k] = coerce(s, v)
  }
  return out as Partial<AttrValues<A>>
}

function coerce(s: AttrSpec, v: unknown): unknown {
  if (v == null) return defaultOf(s)
  switch (s.type) {
    case 'number': {
      let n = typeof v === 'number' ? v : Number(v)
      if (!Number.isFinite(n)) return defaultOf(s)
      if (s.min != null) n = Math.max(s.min, n)
      if (s.max != null) n = Math.min(s.max, n)
      return n
    }
    case 'boolean':
      return v === true || v === 'true' || v === '' || v === 1
    case 'string': {
      const str = String(v)
      return s.options && !s.options.includes(str) ? defaultOf(s) : str
    }
    default:
      if (typeof v === 'string') {
        try {
          return JSON.parse(v)
        } catch {
          return defaultOf(s)
        }
      }
      return v
  }
}

function tiptapAttrs(spec: AttrsSpec) {
  const out: Record<string, { default: unknown; parseHTML: (el: HTMLElement) => unknown; renderHTML: (a: Record<string, unknown>) => Record<string, string> }> = {}
  for (const [k, s] of Object.entries(spec)) {
    const name = `data-${kebab(k)}`
    out[k] = {
      default: defaultOf(s),
      parseHTML: (el) => {
        const raw = el.getAttribute(name)
        return raw == null ? defaultOf(s) : coerce(s, raw)
      },
      renderHTML: (a) => {
        const v = a[k]
        if (v == null) return {}
        return { [name]: s.type === 'json' ? JSON.stringify(v) : String(v) }
      },
    }
  }
  return out
}

// —— Markdown directive（M3 的解析器读取同一份声明） ——

const bare = /^[\w.+-]+$/

/** 只输出与默认值不同的属性：{value=60 label="完成度"} */
export function directiveAttrs(spec: AttrsSpec, attrs: Record<string, unknown>): string {
  const parts: string[] = []
  for (const [k, s] of Object.entries(spec)) {
    const v = attrs[k]
    if (v === undefined || JSON.stringify(v) === JSON.stringify(defaultOf(s))) continue
    const str = s.type === 'json' ? JSON.stringify(v) : String(v)
    parts.push(bare.test(str) ? `${k}=${str}` : `${k}="${str.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`)
  }
  return parts.length ? `{${parts.join(' ')}}` : ''
}

export interface MarkdownSpec {
  /** directive 名称，缺省等于元素名 */
  directive?: string
}

// —— 元素元信息：渲染之外的一切（斜杠、Markdown、飞书、Agent 手册） ——

export type ElementKind = 'block' | 'inline' | 'mark'
export type BlockContent = 'none' | 'inline' | 'blocks'

export interface SlashSpec<Icon = unknown> {
  title: string
  description?: string
  icon?: Icon
  keywords?: string[]
  group?: string
  /** 插入时的初始属性 */
  attrs?: Record<string, unknown>
  /** 自定义插入动作（例如先弹出文件选择）；缺省直接插入元素 */
  run?: (ctx: SlashContext) => void
}

export interface InputRuleSpec {
  find: RegExp
  attrs?: (match: RegExpMatchArray) => Record<string, unknown>
}

export interface FeishuSpec {
  /** 导出为飞书 block；没有时降级为文本（M7） */
  toBlocks?: (node: PMNode) => unknown[]
  /** 飞书 block → 属性（M7） */
  fromBlock?: (block: unknown) => Record<string, unknown> | null
}

export interface AgentSpec {
  /** 给 Agent 的一句话说明，汇总进元素手册 */
  description: string
  /** 示例 Inkwell Markdown，缺省按默认属性自动生成 */
  example?: string
}

export interface ElementMeta {
  kind: ElementKind
  name: string
  attrs: AttrsSpec
  content: BlockContent
  markdown: Required<MarkdownSpec>
  slash?: SlashSpec
  feishu?: FeishuSpec
  agent?: AgentSpec
}

interface CommonSpec<A extends AttrsSpec, Icon> {
  name: string
  attrs?: A
  markdown?: MarkdownSpec
  slash?: SlashSpec<Icon>
  inputRule?: InputRuleSpec
  feishu?: FeishuSpec
  agent?: AgentSpec
}

export interface BlockSpec<A extends AttrsSpec = AttrsSpec, Icon = unknown> extends CommonSpec<A, Icon> {
  /** 'none' 原子块 | 'inline' 单个可编辑行内区域 | 'blocks' 可嵌套子块 */
  content?: BlockContent
  /** 逃生口：追加 / 覆盖 Tiptap NodeConfig 字段 */
  extend?: Partial<NodeConfig>
}

export interface InlineSpec<A extends AttrsSpec = AttrsSpec, Icon = unknown> extends CommonSpec<A, Icon> {
  extend?: Partial<NodeConfig>
}

export interface MarkSpec<A extends AttrsSpec = AttrsSpec, Icon = unknown> extends CommonSpec<A, Icon> {
  /** 渲染标签，默认 span */
  tag?: string
  /** 附加 class；默认 `ink-mark-<name>` */
  className?: string
  /** 由属性计算内联样式，如 `(a) => \`--badge: ${a.color}\`` */
  style?: (attrs: Record<string, unknown>) => string
  /** 光标在边界处继续输入是否沿用该 mark，默认 false */
  inclusive?: boolean
  extend?: Partial<MarkConfig>
}

const metaOf = (kind: ElementKind, spec: CommonSpec<AttrsSpec, unknown>, content: BlockContent): ElementMeta => ({
  kind,
  name: spec.name,
  attrs: spec.attrs ?? {},
  content,
  markdown: { directive: spec.markdown?.directive ?? spec.name },
  slash: spec.slash,
  feishu: spec.feishu,
  agent: spec.agent,
})

const CONTENT: Record<BlockContent, string | undefined> = { none: undefined, inline: 'inline*', blocks: 'block+' }

/**
 * defineBlock 的框架无关部分：生成 Tiptap Node 与元信息。
 * 渲染由 nodeView 注入（@inkwell/react 的 defineBlock 传入 ReactNodeViewRenderer）。
 */
export function createBlockNode<A extends AttrsSpec>(spec: BlockSpec<A>, nodeView?: NodeViewRenderer) {
  const content = spec.content ?? 'none'
  const meta = metaOf('block', spec, content)
  const tag = `div[data-ink-block="${spec.name}"]`
  return Node.create({
    name: spec.name,
    group: 'block',
    content: CONTENT[content],
    atom: content === 'none',
    draggable: true,
    selectable: true,
    defining: content !== 'none',
    isolating: content === 'blocks',
    addStorage: () => ({ inkwell: meta }),
    addAttributes: () => tiptapAttrs(meta.attrs),
    parseHTML: () => [{ tag }],
    renderHTML: ({ HTMLAttributes }) =>
      content === 'none'
        ? ['div', { ...HTMLAttributes, 'data-ink-block': spec.name }]
        : ['div', { ...HTMLAttributes, 'data-ink-block': spec.name }, 0],
    addNodeView: nodeView ? () => nodeView : undefined,
    addInputRules() {
      const r = spec.inputRule
      if (!r) return []
      const getAttributes = (m: RegExpMatchArray) => normalizeAttrs(meta.attrs, r.attrs?.(m) ?? {})
      const rule: InputRule =
        content === 'none'
          ? nodeInputRule({ find: r.find, type: this.type, getAttributes })
          : content === 'inline'
            ? textblockTypeInputRule({ find: r.find, type: this.type, getAttributes })
            : wrappingInputRule({ find: r.find, type: this.type, getAttributes })
      return [rule]
    },
    ...spec.extend,
  })
}

/** defineInline 的框架无关部分：行内原子节点（@人、日期、公式…） */
export function createInlineNode<A extends AttrsSpec>(spec: InlineSpec<A>, nodeView?: NodeViewRenderer) {
  const meta = metaOf('inline', spec, 'none')
  const tag = `span[data-ink-inline="${spec.name}"]`
  return Node.create({
    name: spec.name,
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    addStorage: () => ({ inkwell: meta }),
    addAttributes: () => tiptapAttrs(meta.attrs),
    parseHTML: () => [{ tag }],
    renderHTML: ({ HTMLAttributes }) => ['span', { ...HTMLAttributes, 'data-ink-inline': spec.name }],
    addNodeView: nodeView ? () => nodeView : undefined,
    addInputRules() {
      const r = spec.inputRule
      if (!r) return []
      return [
        nodeInputRule({ find: r.find, type: this.type, getAttributes: (m) => normalizeAttrs(meta.attrs, r.attrs?.(m) ?? {}) }),
      ]
    },
    ...spec.extend,
  })
}

/** 行内样式，例如 `:badge[Beta]{color="sky"}` */
export function defineMark<A extends AttrsSpec>(spec: MarkSpec<A>) {
  const meta = metaOf('mark', spec, 'inline')
  const tag = spec.tag ?? 'span'
  const className = spec.className ?? `ink-mark-${spec.name}`
  return Mark.create({
    name: spec.name,
    inclusive: spec.inclusive ?? false,
    addStorage: () => ({ inkwell: meta }),
    addAttributes: () => tiptapAttrs(meta.attrs),
    parseHTML: () => [{ tag: `${tag}[data-ink-mark="${spec.name}"]` }],
    renderHTML: ({ HTMLAttributes, mark }) => {
      const style = spec.style?.(mark.attrs)
      return [tag, { ...HTMLAttributes, 'data-ink-mark': spec.name, class: className, ...(style ? { style } : {}) }, 0]
    },
    addInputRules() {
      const r = spec.inputRule
      if (!r) return []
      return [markInputRule({ find: r.find, type: this.type, getAttributes: (m) => normalizeAttrs(meta.attrs, r.attrs?.(m) ?? {}) })]
    },
    ...spec.extend,
  })
}

// —— 汇总 ——

/** 编辑器里所有用 define* 声明的元素 */
export function getElements(editor: Editor): ElementMeta[] {
  const storage = editor.storage as unknown as Record<string, { inkwell?: ElementMeta } | undefined>
  return editor.extensionManager.extensions.flatMap((e) => {
    const m = storage[e.name]?.inkwell
    return m ? [m] : []
  })
}

/** 元素对应的 Inkwell Markdown 片段（属性取默认值或传入值） */
export function elementMarkdown(meta: ElementMeta, attrs: Record<string, unknown> = {}, inner = ''): string {
  const a = directiveAttrs(meta.attrs, attrs)
  const d = meta.markdown.directive
  if (meta.kind === 'mark' || meta.kind === 'inline') return `:${d}[${inner}]${a}`
  if (meta.content === 'none') return `::${d}${a}`
  return `:::${d}${a}\n${inner}\n:::`
}

function describeAttr(s: AttrSpec): string {
  const parts: string[] = [s.type]
  if (s.type === 'string' && s.options) parts[0] = s.options.map((o) => JSON.stringify(o)).join(' | ')
  if (s.type === 'number' && (s.min != null || s.max != null)) parts.push(`${s.min ?? '-∞'}–${s.max ?? '∞'}`)
  parts.push(`默认 ${JSON.stringify(defaultOf(s))}`)
  if (s.description) parts.push(s.description)
  return parts.join('，')
}

/** 「元素手册」：给 Agent 的自定义元素说明（Markdown 文本），随 read() 一并提供 */
export function elementManual(elements: ElementMeta[]): string {
  const docs = elements.filter((e) => e.agent)
  if (!docs.length) return ''
  const out = ['# 自定义元素', '']
  for (const e of docs) {
    out.push(`## ${e.name}（${e.kind === 'block' ? '块' : e.kind === 'inline' ? '行内元素' : '行内样式'}）`, '', e.agent!.description, '')
    const attrs = Object.entries(e.attrs)
    if (attrs.length) {
      for (const [k, s] of attrs) out.push(`- \`${k}\`：${describeAttr(s)}`)
      out.push('')
    }
    const example = e.agent!.example ?? elementMarkdown(e, {}, e.content === 'none' ? '' : '…')
    out.push('```markdown', example, '```', '')
  }
  return out.join('\n').trimEnd()
}

/** 由元素的 slash 声明生成斜杠命令 */
export function elementSlashCommands<Icon>(elements: ElementMeta[]): SlashCommand<Icon>[] {
  return elements.flatMap((e) => {
    const s = e.slash as SlashSpec<Icon> | undefined
    if (!s || e.kind === 'mark') return []
    return [
      {
        id: `el:${e.name}`,
        title: s.title,
        description: s.description,
        icon: s.icon,
        keywords: s.keywords,
        group: s.group ?? '组件',
        shortcut: undefined,
        run: s.run ?? (({ editor, range }) => {
          const attrs = { ...Object.fromEntries(Object.entries(e.attrs).map(([k, a]) => [k, defaultOf(a)])), ...normalizeAttrs(e.attrs, s.attrs ?? {}) }
          const content = e.content === 'blocks' ? [{ type: 'paragraph' }] : undefined
          editor.chain().focus().deleteRange(range).insertContent({ type: e.name, attrs, content }).run()
        }),
      },
    ]
  })
}
