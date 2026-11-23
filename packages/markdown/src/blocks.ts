import { type BlockId, createBlockId, type ElementMeta, elementManual, findBlock, getElements, normalizeAttrs } from '@inkwell/core'
import type { Editor, JSONContent } from '@tiptap/core'
import { Fragment, type Node as PMNode, type NodeType, type Schema } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { markdownGuide } from './guide'
import { type InkMarkdown, markdownOf } from './markdown'

/** Agent / 程序对文档的块级操作；内容一律用 Inkwell Markdown 片段 */
export type BlockOp =
  /** ids：按顺序（顶层块，其后是它的列表项）指定新块 ID，不足时生成；不能与文档里已有的块重复。用于流式写入时保持 ID 稳定 */
  | { op: 'insert'; after: BlockId | 'start' | 'end'; markdown: string; ids?: BlockId[] }
  | { op: 'replace'; id: BlockId; markdown: string; ids?: BlockId[] }
  /** 块内精确替换纯文本，保留其余格式。默认要求恰好命中一处；`all: true` 替换全部 */
  | { op: 'patch'; id: BlockId; find: string; replace: string; all?: boolean }
  | { op: 'delete'; id: BlockId }
  | { op: 'move'; id: BlockId; after: BlockId | 'start' | 'end' }
  | { op: 'setAttrs'; id: BlockId; attrs: Record<string, unknown> }

export interface ApplyOptions {
  /** 写入方标识，作为事务 meta `inkOrigin`（M4 用于作者归属与身份色） */
  origin?: string
}

export interface ApplyResult {
  /** 每个操作新产生的块 ID（insert / replace 才有） */
  ids: BlockId[][]
}

export class BlockOpError extends Error {
  constructor(
    message: string,
    readonly index: number,
    readonly op: BlockOp,
  ) {
    super(`操作 #${index}（${op.op}）：${message}`)
    this.name = 'BlockOpError'
  }
}

export interface BlocksApi {
  /** 整篇 Inkwell Markdown，默认带块 ID 注释 */
  read(options?: { ids?: boolean }): string
  /** 单个块的 Markdown（带 ID）；不存在返回 null */
  get(id: BlockId): string | null
  /** 语法说明 + 自定义元素手册，供 Agent 的系统提示使用 */
  manual(): string
  /** 原子执行：任一操作失败则抛 BlockOpError，文档不变；全部成功合并为一步撤销 */
  apply(ops: BlockOp[], options?: ApplyOptions): ApplyResult
}

const LISTS: Record<string, string> = { bulletList: 'listItem', orderedList: 'listItem', taskList: 'taskItem' }
const ITEMS: Record<string, string> = { listItem: 'bulletList', taskItem: 'taskList' }

/** 块 API 的宿主：编辑器，或没有视图的对等端（Agent） */
export interface BlocksHost {
  schema: Schema
  state(): EditorState
  markdown(): InkMarkdown & { frontmatter?: string }
  elements(): ElementMeta[]
  /** 提交事务（已设置 meta `inkOrigin`） */
  dispatch(tr: Transaction): void
}

/** 编辑器上的块 API */
export function createBlocks(editor: Editor): BlocksApi {
  return createBlocksFor({
    schema: editor.schema,
    state: () => editor.state,
    markdown: () => markdownOf(editor),
    elements: () => getElements(editor),
    dispatch: (tr) => editor.view.dispatch(tr),
  })
}

export function createBlocksFor(host: BlocksHost): BlocksApi {
  const md = host.markdown
  const schema = host.schema

  const read: BlocksApi['read'] = ({ ids = true } = {}) =>
    md().serialize(host.state().doc, { ids, frontmatter: md().frontmatter })

  /** 解析 Markdown 片段：清掉片段自带的 ID（避免与现有块冲突），顶层块分配新 ID */
  const parse = (markdown: string): PMNode[] => {
    const { doc } = md().parse(markdown)
    const strip = (n: JSONContent) => {
      if (n.attrs && 'id' in n.attrs) delete n.attrs.id
      n.content?.forEach(strip)
    }
    strip(doc)
    // 空片段解析出来是一个空段落：视为空
    if (doc.content?.length === 1 && doc.content[0]!.type === 'paragraph' && !doc.content[0]!.content && !markdown.trim()) return []
    const nodes: PMNode[] = []
    schema.nodeFromJSON(doc).forEach((n) => nodes.push(n))
    return nodes
  }

  const withId = (n: PMNode, id: BlockId) => (n.type.spec.attrs && 'id' in n.type.spec.attrs ? n.type.create({ ...n.attrs, id }, n.content, n.marks) : n)

  /** 让节点适配插入位置的父节点：列表里只能放列表项，列表外的列表项包成列表 */
  const adapt = (nodes: PMNode[], parent: NodeType): PMNode[] => {
    const itemName = LISTS[parent.name]
    if (itemName) {
      const itemType = schema.nodes[itemName]!
      return nodes.flatMap((n) => {
        if (LISTS[n.type.name]) return n.content.content.map((item) => toItem(item, itemType))
        if (ITEMS[n.type.name]) return [toItem(n, itemType)]
        const para = n.type.name === 'paragraph' ? [n] : [schema.nodes.paragraph!.create(), n]
        return [itemType.create(null, para)]
      })
    }
    // 连续的列表项合进同一个新列表
    const out: PMNode[] = []
    let wrapping: PMNode | null = null
    for (const n of nodes) {
      const listName = ITEMS[n.type.name]
      if (!listName) {
        out.push(n)
        wrapping = null
      } else if (wrapping && wrapping.type.name === listName) {
        wrapping = wrapping.copy(wrapping.content.addToEnd(n))
        out[out.length - 1] = wrapping
      } else {
        wrapping = schema.nodes[listName]!.create(null, n)
        out.push(wrapping)
      }
    }
    return out
  }
  const toItem = (item: PMNode, itemType: NodeType) =>
    item.type === itemType ? item : itemType.create(itemType.name === 'taskItem' ? { id: item.attrs.id, checked: false } : { id: item.attrs.id }, item.content)

  const locate = (tr: Transaction, id: BlockId) => {
    const hit = findBlock(tr.doc, id)
    if (!hit) throw new Error(`找不到块 ${id}`)
    return hit
  }

  /** after 目标 → 插入位置 */
  const insertPos = (tr: Transaction, after: BlockId | 'start' | 'end') => {
    if (after === 'start') return 0
    if (after === 'end') {
      // 末尾的空段落是编辑器补的（TrailingNode）：插到它前面，免得正文中间多出空行
      const last = tr.doc.lastChild
      const trailing = tr.doc.childCount > 1 && last?.type.name === 'paragraph' && last.content.size === 0
      return tr.doc.content.size - (trailing ? last.nodeSize : 0)
    }
    const { node, pos } = locate(tr, after)
    return pos + node.nodeSize
  }

  const insertAt = (tr: Transaction, pos: number, nodes: PMNode[]) => {
    const fitted = adapt(nodes, tr.doc.resolve(pos).parent.type)
    tr.insert(pos, Fragment.from(fitted))
    return fitted
  }

  /** 新块及列表项的 ID（顶层块、列表里的每一项） */
  const idsOf = (nodes: PMNode[]) =>
    nodes.flatMap((n) => [n, ...(LISTS[n.type.name] ? n.content.content : [])]).map((n) => n.attrs.id as BlockId | null).filter((x): x is BlockId => !!x)
  const assignIds = (nodes: PMNode[], tr: Transaction, given: BlockId[] = [], keep?: BlockId) => {
    const queue = [...given]
    const next = () => {
      const id = queue.shift()
      if (!id) return createBlockId()
      if (id !== keep && findBlock(tr.doc, id)) throw new Error(`块 ID ${id} 已存在`)
      return id
    }
    const fresh = (n: PMNode) => (n.attrs.id == null ? withId(n, next()) : n)
    return nodes.map((n) => {
      const top = fresh(n)
      if (!LISTS[n.type.name]) return top
      const items: PMNode[] = []
      top.content.forEach((item) => items.push(fresh(item)))
      return top.copy(Fragment.from(items))
    })
  }

  function run(tr: Transaction, op: BlockOp): BlockId[] {
    switch (op.op) {
      case 'insert': {
        const pos = insertPos(tr, op.after)
        return idsOf(insertAt(tr, pos, assignIds(parse(op.markdown), tr, op.ids)))
      }
      case 'replace': {
        const { node, pos } = locate(tr, op.id)
        const fitted = adapt(assignIds(parse(op.markdown), tr, op.ids, op.id), tr.doc.resolve(pos).parent.type)
        // 替换后的第一个块沿用原 ID，Agent 可以继续按同一个 ID 操作
        if (fitted[0]) fitted[0] = withId(fitted[0], op.id)
        if (ITEMS[node.type.name] && fitted[0] && !ITEMS[fitted[0].type.name]) throw new Error('列表项只能替换为列表项')
        if (!fitted.length) tr.deleteRange(pos, pos + node.nodeSize)
        else tr.replaceWith(pos, pos + node.nodeSize, Fragment.from(fitted))
        return idsOf(fitted)
      }
      case 'patch': {
        if (!op.find) throw new Error('find 不能为空')
        const { node, pos } = locate(tr, op.id)
        const hits: { from: number; to: number }[] = []
        node.descendants((child, offset) => {
          if (!child.isTextblock) return true
          // 只在单个文本块内匹配；行内原子节点占一个位置，用 ￼ 占位
          const start = pos + 1 + offset + 1
          const text = child.textBetween(0, child.content.size, undefined, '￼')
          for (let i = text.indexOf(op.find); i >= 0; i = text.indexOf(op.find, i + op.find.length)) {
            hits.push({ from: start + i, to: start + i + op.find.length })
          }
          return false
        })
        if (node.isTextblock) {
          const text = node.textBetween(0, node.content.size, undefined, '￼')
          for (let i = text.indexOf(op.find); i >= 0; i = text.indexOf(op.find, i + op.find.length)) {
            hits.push({ from: pos + 1 + i, to: pos + 1 + i + op.find.length })
          }
        }
        if (!hits.length) throw new Error(`块 ${op.id} 里找不到「${op.find}」`)
        if (hits.length > 1 && !op.all) throw new Error(`「${op.find}」在块 ${op.id} 里出现 ${hits.length} 次，请给出更长的片段或设置 all: true`)
        // 从后往前替换，前面的位置不受影响
        for (const h of hits.reverse()) {
          if (op.replace) tr.insertText(op.replace, h.from, h.to)
          else tr.delete(h.from, h.to)
        }
        return []
      }
      case 'delete': {
        const { node, pos } = locate(tr, op.id)
        tr.deleteRange(pos, pos + node.nodeSize)
        return []
      }
      case 'move': {
        if (op.after === op.id) return []
        const { node, pos } = locate(tr, op.id)
        if (op.after !== 'start' && op.after !== 'end' && findBlock(node, op.after)) throw new Error('不能移动到自身内部')
        tr.deleteRange(pos, pos + node.nodeSize)
        insertAt(tr, insertPos(tr, op.after), [node])
        return []
      }
      case 'setAttrs': {
        const { node, pos } = locate(tr, op.id)
        const meta = host.elements().find((e) => e.name === node.type.name)
        const known = node.type.spec.attrs ?? {}
        const { id: _id, ...rest } = op.attrs
        const clean = meta
          ? normalizeAttrs(meta.attrs, rest)
          : Object.fromEntries(Object.entries(rest).filter(([k]) => k in known))
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...clean })
        return []
      }
    }
  }

  return {
    read,
    get(id) {
      const hit = findBlock(host.state().doc, id)
      if (!hit) return null
      const list = ITEMS[hit.node.type.name]
      const doc = schema.topNodeType.create(null, list ? schema.nodes[list]!.create(null, hit.node) : hit.node)
      return md().serialize(doc, { ids: true }).trimEnd()
    },
    manual() {
      const elements = elementManual(host.elements())
      return elements ? `${markdownGuide()}\n\n${elements}` : markdownGuide()
    },
    apply(ops, { origin = 'api' } = {}) {
      const tr = host.state().tr
      const ids: BlockId[][] = []
      ops.forEach((op, i) => {
        try {
          ids.push(run(tr, op))
        } catch (e) {
          throw e instanceof BlockOpError ? e : new BlockOpError(e instanceof Error ? e.message : String(e), i, op)
        }
      })
      if (tr.docChanged) {
        tr.setMeta('inkOrigin', origin)
        host.dispatch(tr)
      }
      return { ids }
    },
  }
}
