import { type ElementMeta, getElements } from '@inkwell/core'
import { type Editor, type Extensions, flattenExtensions, getExtensionField, getSchema, type JSONContent } from '@tiptap/core'
import type { Node as PMNode, Schema } from '@tiptap/pm/model'
import type { Root } from 'mdast'
import { directiveFromMarkdown, directiveToMarkdown } from 'mdast-util-directive'
import { defaultHandlers, type Handle } from 'mdast-util-to-markdown'
import { directive } from 'micromark-extension-directive'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import remarkStringify from 'remark-stringify'
import { type Processor, unified } from 'unified'
import { createContext, ID_COMMENT } from './context'
import { highlightFromMarkdown, highlightSyntax, highlightToMarkdown } from './highlight'
import { type ParseResult, parseRoot } from './parse'
import { type SerializeOptions, serializeDoc } from './serialize'

export interface ToMarkdownOptions extends SerializeOptions {
  /** 写在文首的 YAML frontmatter（不含 `---`） */
  frontmatter?: string
}

export interface InkMarkdown {
  /** Inkwell Markdown → Tiptap JSON（doc） */
  parse(markdown: string): ParseResult
  /** 文档（ProseMirror 节点或 Tiptap JSON）→ Inkwell Markdown */
  serialize(doc: PMNode | JSONContent, options?: ToMarkdownOptions): string
}

/**
 * 强调统一用 `*`：默认实现在嵌套时会换成 `_`，而 `_` 两侧是中文字符时不成立，只能把汉字编码成 &#x…;
 */
const asterisk = (base: Handle, construct: 'emphasis' | 'strong', size: number) => {
  const h = ((...args: Parameters<Handle>) => base(...args)) as Handle & { peek?: unknown; attention?: unknown }
  h.peek = () => '*'
  h.attention = () => ({ construct, markers: ['*'], sizes: [size] })
  return h
}

/** directive（数值等无空格的属性不加引号）与 ==高亮== */
function remarkInkwell(this: Processor) {
  const data = this.data()
  ;(data.micromarkExtensions ??= []).push(directive(), highlightSyntax())
  ;(data.fromMarkdownExtensions ??= []).push(directiveFromMarkdown(), highlightFromMarkdown())
  ;(data.toMarkdownExtensions ??= []).push(
    directiveToMarkdown({ preferUnquoted: true, collapseEmptyAttributes: false }),
    highlightToMarkdown(),
    { handlers: { emphasis: asterisk(defaultHandlers.emphasis, 'emphasis', 1), strong: asterisk(defaultHandlers.strong, 'strong', 2) } },
  )
}

const processor = unified()
  .use(remarkParse)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkGfm, { singleTilde: false, tablePipeAlign: false })
  .use(remarkMath)
  .use(remarkInkwell)
  .use(remarkStringify, {
    bullet: '-',
    emphasis: '*',
    strong: '*',
    rule: '-',
    fences: true,
    listItemIndent: 'one',
    // ID 注释紧贴它标注的块
    join: [(left) => (left.type === 'html' && ID_COMMENT.test(left.value) ? 0 : undefined)],
  })
  .freeze()

/** 基于 schema 与自定义元素声明创建转换器（纯函数，不依赖编辑器实例） */
export function createMarkdown({ schema, elements = [] }: { schema: Schema; elements?: ElementMeta[] }): InkMarkdown {
  const ctx = createContext(schema, elements)
  return {
    parse(markdown) {
      const root = processor.parse(markdown) as Root
      return parseRoot(root, markdown, ctx)
    },
    serialize(doc, options = {}) {
      const json = 'toJSON' in doc && typeof doc.toJSON === 'function' ? (doc as PMNode).toJSON() as JSONContent : (doc as JSONContent)
      const root = serializeDoc(json, ctx, options)
      if (options.frontmatter != null) root.children.unshift({ type: 'yaml', value: options.frontmatter.replace(/\n+$/, '') })
      if (!root.children.length) return ''
      return processor.stringify(root)
    },
  }
}

/** 从扩展列表里收集 define* 元素声明（编辑器创建前使用，例如把 Markdown 转成初始内容） */
export function elementsOfExtensions(extensions: Extensions): ElementMeta[] {
  return flattenExtensions(extensions).flatMap((e) => {
    const addStorage = getExtensionField<(() => { inkwell?: ElementMeta }) | undefined>(e, 'addStorage', {
      name: e.name,
      options: e.options,
    } as never)
    const meta = addStorage?.()?.inkwell
    return meta ? [meta] : []
  })
}

/** 编辑器创建前：用扩展列表把 Markdown 转成 Tiptap JSON */
export function markdownToJSON(markdown: string, extensions: Extensions): JSONContent {
  return createMarkdown({ schema: getSchema(extensions), elements: elementsOfExtensions(extensions) }).parse(markdown).doc
}

const cache = new WeakMap<Editor, InkMarkdown & { frontmatter?: string }>()

/** 编辑器对应的转换器（按编辑器缓存） */
export function markdownOf(editor: Editor): InkMarkdown & { frontmatter?: string } {
  let md = cache.get(editor)
  if (!md) {
    md = createMarkdown({ schema: editor.schema, elements: getElements(editor) })
    cache.set(editor, md)
  }
  return md
}

/** 当前文档 → Inkwell Markdown；`setMarkdown` 读入的 frontmatter 会原样写回 */
export function getMarkdown(editor: Editor, options: ToMarkdownOptions = {}): string {
  const md = markdownOf(editor)
  return md.serialize(editor.state.doc, { frontmatter: md.frontmatter, ...options })
}

/** 用 Markdown 替换整篇文档。默认进撤销历史 */
export function setMarkdown(editor: Editor, markdown: string, { history = true }: { history?: boolean } = {}): void {
  const md = markdownOf(editor)
  const { doc, frontmatter } = md.parse(markdown)
  md.frontmatter = frontmatter
  const node = editor.schema.nodeFromJSON(doc)
  const { tr } = editor.state
  tr.replaceWith(0, tr.doc.content.size, node.content)
  if (!history) tr.setMeta('addToHistory', false)
  editor.view.dispatch(tr)
}

