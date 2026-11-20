import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { ResolvedMotion, TypingStyle } from '../motion'
import { springEasing } from '../spring'

export interface TypingOptions {
  getMotion: () => ResolvedMotion
  /** 单次插入超过这么多字符不做逐字动画（视为粘贴） */
  maxChars: number
}

type Meta = { add?: { from: number; to: number; style: TypingStyle }; remove?: number[] }

export const typingKey = new PluginKey<DecorationSet>('inkTyping')

/** 本次事务新插入的文本区间（新文档坐标） */
export function insertedRanges(tr: Transaction): [number, number][] {
  let ranges: [number, number][] = []
  for (const map of tr.mapping.maps) {
    ranges = ranges.map(([f, t]) => [map.map(f, 1), map.map(t, -1)] as [number, number]).filter(([f, t]) => t > f)
    map.forEach((_a, _b, from, to) => {
      if (to > from) ranges.push([from, to])
    })
  }
  return ranges
}

/**
 * 输入动画：新插入的字符临时包一层 Decoration，CSS 动画（弹簧采样的 linear() 缓动）结束后移除。
 * 组字期间不动 DOM，上屏后对整段汉字做一次淡入。
 */
export const InkTyping = Extension.create<TypingOptions>({
  name: 'inkTyping',

  addOptions() {
    return { getMotion: () => ({}) as ResolvedMotion, maxChars: 40 }
  },

  addProseMirrorPlugins() {
    const { getMotion, maxChars } = this.options
    let seq = 0
    const queue: { id: number; ms: number }[] = []
    let easingCache: { key: string; easing: string } | null = null
    let composing: { from: number; to: number } | null = null

    const easing = (m: ResolvedMotion) => {
      const key = JSON.stringify(m.spring)
      if (easingCache?.key !== key) easingCache = { key, easing: springEasing(m.spring).easing }
      return easingCache.easing
    }

    const deco = (from: number, to: number, style: TypingStyle, m: ResolvedMotion) => {
      const id = ++seq
      queue.push({ id, ms: m.typing.duration })
      return Decoration.inline(
        from,
        to,
        {
          class: `ink-typed ink-typed-${style}`,
          style: `--ink-typed-dur:${m.typing.duration}ms;--ink-typed-ease:${easing(m)}`,
          'data-ink-typed': String(id),
        },
        { id },
      )
    }

    return [
      new Plugin<DecorationSet>({
        key: typingKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            set = set.map(tr.mapping, tr.doc)
            const meta = tr.getMeta(typingKey) as Meta | undefined
            if (meta?.remove) set = set.remove(set.find(undefined, undefined, (s) => meta.remove!.includes(s.id)))
            const m = getMotion()
            if (!m.typing?.enabled) return set
            if (meta?.add) {
              const { from, to, style } = meta.add
              if (to <= tr.doc.content.size && tr.doc.textBetween(from, to)) set = set.add(tr.doc, [deco(from, to, style, m)])
            }
            if (!tr.docChanged || tr.getMeta('uiEvent') === 'paste' || tr.getMeta('uiEvent') === 'drop') return set

            const ranges = insertedRanges(tr)
            if (tr.getMeta('composition') !== undefined || composing) {
              // 组字中：只记录区间，不加 Decoration，避免打断输入法
              if (composing) composing = { from: tr.mapping.map(composing.from, -1), to: tr.mapping.map(composing.to, 1) }
              for (const [f, t] of ranges) {
                composing = composing ? { from: Math.min(composing.from, f), to: Math.max(composing.to, t) } : { from: f, to: t }
              }
              return set
            }
            const total = ranges.reduce((n, [f, t]) => n + (t - f), 0)
            if (!total || total > maxChars) return set
            const add = ranges.filter(([f, t]) => tr.doc.textBetween(f, t)).map(([f, t]) => deco(f, t, m.typing.style, m))
            return add.length ? set.add(tr.doc, add) : set
          },
        },
        props: {
          decorations: (state) => typingKey.getState(state),
          handleDOMEvents: {
            compositionstart: (view) => {
              const { from } = view.state.selection
              composing = { from, to: from }
              return false
            },
            compositionend: (view) => {
              // PM 可能在 compositionend 之后才提交最后一个事务
              setTimeout(() => commit(view), 0)
              return false
            },
          },
        },
        view() {
          const timers = new Set<ReturnType<typeof setTimeout>>()
          return {
            update(v) {
              while (queue.length) {
                const { id, ms } = queue.shift()!
                const t = setTimeout(() => {
                  timers.delete(t)
                  if (v.isDestroyed) return
                  v.dispatch(v.state.tr.setMeta(typingKey, { remove: [id] } satisfies Meta).setMeta('addToHistory', false))
                }, ms + 60)
                timers.add(t)
              }
            },
            destroy() {
              for (const t of timers) clearTimeout(t)
            },
          }
        },
      }),
    ]

    function commit(view: EditorView) {
      const c = composing
      composing = null
      if (!c || view.isDestroyed || c.to <= c.from) return
      const m = getMotion()
      if (!m.typing?.enabled) return
      view.dispatch(
        view.state.tr.setMeta(typingKey, { add: { ...c, style: 'fade' } } satisfies Meta).setMeta('addToHistory', false),
      )
    }
  },
})
