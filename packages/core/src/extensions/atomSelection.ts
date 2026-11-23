import { Extension } from '@tiptap/core'
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export const atomSelectionKey = new PluginKey('inkAtomSelection')

/**
 * 范围选区（拖选、Shift 扩选、全选）覆盖到的原子节点（公式、图表、图片、分割线、行内公式…）
 * 加 `ink-atom-in-selection` 类：自定义选区层只画文字，原生选区又是透明的，不加就看不出它们被选中了。
 * 另外：选中原子节点后按 Enter 进入它的源码编辑。
 */
export const InkAtomSelection = Extension.create({
  name: 'inkAtomSelection',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: atomSelectionKey,
        props: {
          // 选中原子节点时按 Enter：聚焦节点里标了 data-ink-enter 的输入框（公式 / 图表源码）
          handleKeyDown(view, event) {
            if (event.key !== 'Enter' || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false
            const sel = view.state.selection
            if (!(sel instanceof NodeSelection)) return false
            const dom = view.nodeDOM(sel.from)
            const target = dom instanceof HTMLElement ? dom.querySelector<HTMLElement>('[data-ink-enter]') : null
            if (!target) return false
            event.preventDefault()
            target.focus()
            return true
          },
          decorations(state) {
            const { selection, doc } = state
            if (selection.empty || selection instanceof NodeSelection) return null
            const decos: Decoration[] = []
            const { from, to } = selection
            doc.nodesBetween(from, to, (node, pos) => {
              if (node.isText) return false
              if (node.isAtom) {
                if (pos >= from && pos + node.nodeSize <= to) {
                  decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'ink-atom-in-selection' }))
                }
                return false
              }
              return true
            })
            return decos.length ? DecorationSet.create(doc, decos) : null
          },
        },
      }),
    ]
  },
})
