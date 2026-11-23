import { Extension, getExtensionField } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { type EditorState, Plugin, PluginKey } from '@tiptap/pm/state'
import { Mapping } from '@tiptap/pm/transform'

export type BlockId = string

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

/** b_ + 8 位 [0-9a-z]，约 2.8e12 种 */
export function createBlockId(): BlockId {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  let s = 'b_'
  for (const b of bytes) s += ALPHABET[b % 36]
  return s
}

export interface BlockIdOptions {
  /** 属性名 */
  attribute: string
  /** 额外参与编号的节点类型；默认已包含所有 group 含 block 的节点以及 listItem / taskItem */
  types: string[]
  /** 不参与编号的节点类型 */
  exclude: string[]
  generate: () => BlockId
}

export const blockIdKey = new PluginKey('inkBlockId')

/**
 * 稳定块 ID：所有块级节点带 `id` 属性（`data-id`）。
 * - 新建、拆分出来的块自动分配新 ID（keepOnSplit: false）；
 * - 粘贴、复制产生的重复 ID：保留文档中第一次出现的那个，其余重新分配；
 * - 撤销恢复的块保留原 ID。
 */
export const BlockIdExtension = Extension.create<BlockIdOptions>({
  name: 'inkBlockId',

  addOptions() {
    return {
      attribute: 'id',
      types: ['listItem', 'taskItem'],
      exclude: ['tableRow', 'tableCell', 'tableHeader'],
      generate: createBlockId,
    }
  },

  addGlobalAttributes() {
    const { attribute, exclude } = this.options
    const auto = this.extensions
      .filter((e) => e.type === 'node' && !exclude.includes(e.name))
      .filter((e) => {
        const ctx = { name: e.name, options: e.options, storage: e.storage } as never
        const group = getExtensionField<string | undefined>(e, 'group', ctx)
        return typeof group === 'string' && group.split(' ').includes('block')
      })
      .map((e) => e.name)
    const types = [...new Set([...auto, ...this.options.types])].filter((t) => !exclude.includes(t))
    return [
      {
        types,
        attributes: {
          [attribute]: {
            default: null,
            keepOnSplit: false,
            parseHTML: (el) => el.getAttribute('data-id'),
            renderHTML: (a) => (a[attribute] ? { 'data-id': a[attribute] } : {}),
          },
        },
      },
    ]
  },

  addProseMirrorPlugins() {
    const { attribute, generate } = this.options
    const hasId = (node: PMNode) => !!node.type.spec.attrs && attribute in node.type.spec.attrs
    /**
     * old / mapping：本批事务前的文档与映射。块类型被替换（段落 → 标题）时属性会丢，
     * 用逆映射找到原位置上的旧块，若它的 ID 在新文档里已不存在就沿用。
     */
    const assign = (state: EditorState, old?: PMNode, mapping?: Mapping) => {
      // 空文档的占位段落不编号：协作模式下这次修改会被写进 Y 文档，让它「非空」，
      // 挡住随后到达的持久化内容 / 初始内容，并触发一次无意义的自动版本
      const { doc } = state
      if (doc.childCount === 1 && doc.firstChild!.isTextblock && doc.firstChild!.content.size === 0) return null
      const present = new Set<string>()
      state.doc.descendants((node) => {
        const id = hasId(node) ? (node.attrs[attribute] as string | null) : null
        if (id) present.add(id)
        return !node.isTextblock
      })
      const inverse = mapping?.invert()
      const seen = new Set<string>()
      const tr = state.tr
      let changed = false
      state.doc.descendants((node, pos) => {
        if (!hasId(node)) return !node.isTextblock
        const id = node.attrs[attribute] as string | null
        if (id && !seen.has(id)) {
          seen.add(id)
          return !node.isTextblock
        }
        let next: string | null = null
        if (!id && old && inverse) {
          const o = inverse.map(pos, 1)
          const prev = o >= 0 && o < old.content.size ? old.nodeAt(o) : null
          const prevId = prev && hasId(prev) ? (prev.attrs[attribute] as string | null) : null
          if (prevId && !present.has(prevId) && !seen.has(prevId)) next = prevId
        }
        if (!next) {
          next = generate()
          while (seen.has(next) || present.has(next)) next = generate()
        }
        seen.add(next)
        tr.setNodeAttribute(pos, attribute, next)
        changed = true
        return !node.isTextblock
      })
      return changed ? tr.setMeta('addToHistory', false).setMeta(blockIdKey, true).setMeta('inkNoLayout', true) : null
    }
    return [
      new Plugin({
        key: blockIdKey,
        appendTransaction: (trs, oldState, state) => {
          if (!trs.some((t) => t.docChanged)) return null
          const mapping = new Mapping()
          for (const t of trs) mapping.appendMapping(t.mapping)
          return assign(state, oldState.doc, mapping)
        },
        view: (view) => {
          // 初始内容在插件安装前就已存在，补一次
          queueMicrotask(() => {
            if (view.isDestroyed) return
            const tr = assign(view.state)
            if (tr) view.dispatch(tr)
          })
          return {}
        },
      }),
    ]
  },
})

/** 按 ID 找块：返回节点与其前位置 */
export function findBlock(doc: PMNode, id: BlockId, attribute = 'id'): { node: PMNode; pos: number } | null {
  let out: { node: PMNode; pos: number } | null = null
  doc.descendants((node, pos) => {
    if (out) return false
    if (node.attrs[attribute] === id) {
      out = { node, pos }
      return false
    }
    return !node.isTextblock
  })
  return out
}
