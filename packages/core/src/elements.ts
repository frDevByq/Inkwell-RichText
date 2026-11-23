import type { Extensions } from '@tiptap/core'
import { type BlockSpec, createBlockNode, createInlineNode, defineMark, type InlineSpec, type MarkSpec } from './define'
import { inkwellKit } from './extensions/kit'

/*
 * 内置元素的框架无关部分（名称、属性、Markdown、Agent 说明）。
 * @inkwell/react 在此基础上加渲染与图标；CLI 等无界面环境直接用它们构建同一份 schema。
 */

export const calloutTones = ['info', 'tip', 'warning', 'danger', 'note'] as const
export type CalloutTone = (typeof calloutTones)[number]

export const calloutSpec = {
  name: 'callout',
  content: 'blocks',
  attrs: {
    tone: { type: 'string', options: calloutTones, default: 'info', description: '决定底色与默认图标' },
    icon: { type: 'string', default: '', description: 'emoji，留空用 tone 的默认图标' },
  },
  // ::: 或 :::warning 加空格
  inputRule: {
    find: /^:::([a-z]+)?\s$/,
    attrs: (m: RegExpMatchArray) => ({ tone: m[1] ?? 'info' }),
  },
  agent: { description: '提示框（Callout），tone 取 info / tip / warning / danger / note，内部是普通 Markdown 块' },
} as const satisfies BlockSpec

export const mathBlockSpec = {
  name: 'mathBlock',
  attrs: { latex: { type: 'string', default: '', description: 'LaTeX 源码' } },
  markdown: { directive: 'math' },
  inputRule: { find: /^\$\$\s$/ },
  agent: { description: '块级 LaTeX 公式（KaTeX 语法）', example: '$$\nE = mc^2\n$$' },
} as const satisfies BlockSpec

export const mathInlineSpec = {
  name: 'mathInline',
  attrs: { latex: { type: 'string', default: '', description: 'LaTeX 源码' } },
  markdown: { directive: 'math' },
  agent: { description: '行内 LaTeX 公式', example: '$x^2$' },
} as const satisfies InlineSpec

export const mermaidSpec = {
  name: 'mermaid',
  attrs: { code: { type: 'string', default: '', description: 'Mermaid 源码' } },
  agent: {
    description: 'Mermaid 图表（flowchart / sequenceDiagram / gantt 等），Markdown 中写作 mermaid 代码块',
    example: '```mermaid\nflowchart LR\n  A --> B\n```',
  },
} as const satisfies BlockSpec

export const imageSpec = {
  name: 'image',
  attrs: {
    src: { type: 'string', default: '' },
    alt: { type: 'string', default: '' },
    caption: { type: 'string', default: '', description: '图片下方的说明文字' },
    width: { type: 'number', default: 0, min: 0, description: '显示宽度 px，0 为原始宽度（不超过正文列宽）' },
    uploading: { type: 'boolean', default: false },
    error: { type: 'boolean', default: false },
  },
  agent: { description: '图片，src 为地址，caption 为说明，width 为显示宽度（0 自适应）', example: '![说明](https://example.com/a.png)' },
} as const satisfies BlockSpec

export interface HeadlessElements {
  blocks?: BlockSpec[]
  inlines?: InlineSpec[]
  marks?: MarkSpec[]
  /** 其他 Tiptap 扩展（只要 schema 部分，不需要视图） */
  extensions?: Extensions
}

/**
 * 无界面环境（Node、Worker）用的扩展列表：与 `<Inkwell.Root>` 默认配置的 schema 一致，没有视图和动效。
 * 宿主的自定义元素以框架无关的 spec 传入（即 defineBlock 去掉 render 的部分）。
 */
export function headlessExtensions({ blocks = [], inlines = [], marks = [], extensions = [] }: HeadlessElements = {}): Extensions {
  return [
    ...inkwellKit({ getMotion: () => ({ enabled: false }) as never, history: false }),
    createBlockNode(calloutSpec),
    createBlockNode(mathBlockSpec),
    createInlineNode(mathInlineSpec),
    createBlockNode(mermaidSpec),
    createBlockNode(imageSpec),
    ...blocks.map((s) => createBlockNode(s)),
    ...inlines.map((s) => createInlineNode(s)),
    ...marks.map((s) => defineMark(s)),
    ...extensions,
  ]
}
