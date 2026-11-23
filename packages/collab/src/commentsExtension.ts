import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { commentRange, createAnchor } from './comments'
import type { InkwellDoc } from './doc'
import { fragmentSize } from './ywalk'

export interface CommentsPluginState {
  /** 当前选中的线程 */
  active: string | null
  /** 正在新建的评论（选区），提交前只是本地高亮 */
  draft: { from: number; to: number } | null
  /** 未解决、未脱离线程的当前范围（文档顺序） */
  ranges: { id: string; from: number; to: number }[]
  set: DecorationSet
}

type Meta = Partial<Pick<CommentsPluginState, 'active' | 'draft'>> & { ranges?: CommentsPluginState['ranges'] }

export const commentsKey = new PluginKey<CommentsPluginState>('inkComments')

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    inkComments: {
      /** 以当前选区开始新建评论（选区为空时不执行） */
      startComment: () => ReturnType
      cancelComment: () => ReturnType
      /** 提交新建的评论并选中它 */
      submitComment: (body: string) => ReturnType
      setActiveComment: (id: string | null) => ReturnType
    }
  }
}

const decorate = (doc: CommentsPluginState['ranges'], active: string | null, draft: CommentsPluginState['draft']) => {
  const out: Decoration[] = []
  for (const r of doc) {
    out.push(
      Decoration.inline(r.from, r.to, { class: r.id === active ? 'ink-comment ink-comment-active' : 'ink-comment', 'data-comment': r.id }, { comment: r.id }),
    )
  }
  if (draft && draft.to > draft.from) out.push(Decoration.inline(draft.from, draft.to, { class: 'ink-comment ink-comment-active ink-comment-draft' }))
  return out
}

/**
 * 评论在正文里的高亮：锚点存的是 Y 相对位置，每次正文或评论变化后重新换算成 ProseMirror 坐标。
 * 本地输入期间先按事务映射，换算在微任务里完成，所以远端整块替换也不会丢高亮。
 */
export const InkComments = Extension.create<{ doc: InkwellDoc | null }>({
  name: 'inkComments',

  addOptions() {
    return { doc: null }
  },

  addCommands() {
    const doc = this.options.doc!
    return {
      startComment:
        () =>
        ({ state, tr, dispatch }) => {
          const { from, to, empty } = state.selection
          if (empty) return false
          if (dispatch) tr.setMeta(commentsKey, { draft: { from, to }, active: null } satisfies Meta).setMeta('addToHistory', false)
          return true
        },
      cancelComment:
        () =>
        ({ tr, dispatch }) => {
          if (dispatch) tr.setMeta(commentsKey, { draft: null } satisfies Meta).setMeta('addToHistory', false)
          return true
        },
      submitComment:
        (body) =>
        ({ state, tr, dispatch }) => {
          const draft = commentsKey.getState(state)?.draft
          if (!draft || !body.trim()) return false
          const size = fragmentSize(doc.fragment, state.schema)
          if (size == null || draft.to > size) return false
          const anchor = createAnchor(doc.fragment, state.doc, draft.from, draft.to)
          if (!anchor) return false
          if (dispatch) {
            const t = doc.comments.create({ anchor, body: body.trim() })
            tr.setMeta(commentsKey, { draft: null, active: t.id } satisfies Meta).setMeta('addToHistory', false)
          }
          return true
        },
      setActiveComment:
        (id) =>
        ({ tr, dispatch }) => {
          if (dispatch) tr.setMeta(commentsKey, { active: id } satisfies Meta).setMeta('addToHistory', false)
          return true
        },
    }
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Alt-m': () => this.editor.commands.startComment(),
      Escape: () => {
        const s = commentsKey.getState(this.editor.state)
        if (s?.draft) return this.editor.commands.cancelComment()
        if (s?.active) return this.editor.commands.setActiveComment(null)
        return false
      },
    }
  },

  addProseMirrorPlugins() {
    const doc = this.options.doc!
    const compute = (view: EditorView): CommentsPluginState['ranges'] | null => {
      const { schema } = view.state
      // 编辑器补的末尾空段落可能还没写进 Y：只要 Y 不比编辑器长，前面的坐标就一致
      const size = fragmentSize(doc.fragment, schema)
      if (size == null || size > view.state.doc.content.size) return null
      const out: CommentsPluginState['ranges'] = []
      for (const t of doc.comments.list()) {
        if (t.resolved) continue
        const r = commentRange(doc.fragment, schema, t.anchor)
        if (r) out.push({ id: t.id, ...r })
      }
      return out.sort((a, b) => a.from - b.from || a.to - b.to)
    }

    return [
      new Plugin<CommentsPluginState>({
        key: commentsKey,
        state: {
          init: () => ({ active: null, draft: null, ranges: [], set: DecorationSet.empty }),
          apply(tr, s) {
            const meta = tr.getMeta(commentsKey) as Meta | undefined
            if (!meta && !tr.docChanged) return s
            let { active, draft, ranges, set } = s
            if (tr.docChanged) {
              ranges = ranges
                .map((r) => ({ id: r.id, from: tr.mapping.map(r.from, 1), to: tr.mapping.map(r.to, -1) }))
                .filter((r) => r.to > r.from)
              if (draft) {
                draft = { from: tr.mapping.map(draft.from, 1), to: tr.mapping.map(draft.to, -1) }
                if (draft.to <= draft.from) draft = null
              }
            }
            if (meta?.ranges) ranges = meta.ranges
            if (meta && 'active' in meta) active = meta.active ?? null
            if (meta && 'draft' in meta) draft = meta.draft ?? null
            if (active && !ranges.some((r) => r.id === active) && !doc.comments.get(active)) active = null
            set = DecorationSet.create(tr.doc, decorate(ranges, active, draft))
            return { active, draft, ranges, set }
          },
        },
        props: {
          decorations: (state) => commentsKey.getState(state)?.set,
          handleClick(view, pos) {
            const s = commentsKey.getState(view.state)
            if (!s || s.draft) return false
            // 重叠时取最短的那条
            const hit = s.ranges.filter((r) => r.from <= pos && pos <= r.to).sort((a, b) => a.to - a.from - (b.to - b.from))[0]
            const next = hit?.id ?? null
            if (next !== s.active) view.dispatch(view.state.tr.setMeta(commentsKey, { active: next } satisfies Meta).setMeta('addToHistory', false))
            return false
          },
        },
        view(view) {
          let queued = false
          const refresh = () => {
            if (queued) return
            queued = true
            queueMicrotask(() => {
              queued = false
              if (view.isDestroyed) return
              const ranges = compute(view)
              if (!ranges) return
              if (JSON.stringify(ranges) === JSON.stringify(commentsKey.getState(view.state)?.ranges ?? [])) return
              view.dispatch(view.state.tr.setMeta(commentsKey, { ranges } satisfies Meta).setMeta('addToHistory', false))
            })
          }
          const map = doc.ydoc.getMap('comments')
          const onComments = () => refresh()
          map.observeDeep(onComments)
          refresh()
          return {
            update(v, prev) {
              if (!v.state.doc.eq(prev.doc)) refresh()
            },
            destroy: () => map.unobserveDeep(onComments),
          }
        },
      }),
    ]
  },
})
