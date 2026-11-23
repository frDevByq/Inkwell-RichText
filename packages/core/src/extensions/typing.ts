import { Extension } from '@tiptap/core'
import { DOMSerializer, type Fragment } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { ResolvedMotion, TypingStyle } from '../motion'

/**
 * 字符级动画不用弹簧采样曲线：弹簧的 linear() 前段极陡（约 30% 时长就完成 75%），
 * 逐字淡入淡出会显得一闪而过。这里用缓和的曲线，让可见过程接近设定时长。
 */
const ENTER_EASE = 'cubic-bezier(0.2, 0.7, 0.3, 1)'
const EXIT_EASE = 'cubic-bezier(0.45, 0, 0.25, 1)'

export interface TypingOptions {
  getMotion: () => ResolvedMotion
  /** 单次插入超过这么多字符不做逐字动画（视为粘贴） */
  maxChars: number
}

type Meta = { add?: { from: number; to: number; style: TypingStyle }; remove?: number[] }

export const typingKey = new PluginKey<DecorationSet>('inkTyping')

/**
 * 远端（协作对等端、Agent）的修改以「整块替换」到达：步骤区间覆盖整个块，按步骤算会把整块当成新插入。
 * 这类事务按新旧文档的实际差异收窄成一个区间。
 */
function isRemote(tr: Transaction): boolean {
  return tr.getMeta('y-sync$') !== undefined
}

function diffRange(tr: Transaction): { from: number; toA: number; toB: number } | null {
  const a = tr.before.content
  const b = tr.doc.content
  const from = a.findDiffStart(b)
  if (from == null) return null
  const end = a.findDiffEnd(b)!
  let { a: toA, b: toB } = end
  // 重复内容会让两端交叉，取不交叉的那一侧
  const over = Math.max(0, from - Math.min(toA, toB))
  toA += over
  toB += over
  return { from, toA, toB }
}

/** 本次事务新插入的文本区间（新文档坐标） */
export function insertedRanges(tr: Transaction): [number, number][] {
  if (isRemote(tr)) {
    const d = diffRange(tr)
    return d && d.toB > d.from ? [[d.from, d.toB]] : []
  }
  let ranges: [number, number][] = []
  for (const map of tr.mapping.maps) {
    ranges = ranges.map(([f, t]) => [map.map(f, 1), map.map(t, -1)] as [number, number]).filter(([f, t]) => t > f)
    map.forEach((_a, _b, from, to) => {
      if (to > from) ranges.push([from, to])
    })
  }
  return ranges
}

export interface Deletion {
  /** 新文档中的位置 */
  pos: number
  /** 旧位置区间（删除发生时那一步的文档坐标） */
  from: number
  to: number
  content: Fragment
}

/** 本次事务在同一个文本块内删除的行内内容（跨块删除交给 FLIP） */
export function deletedRanges(tr: Transaction): Deletion[] {
  const out: Deletion[] = []
  if (isRemote(tr)) {
    const d = diffRange(tr)
    if (!d || d.toA <= d.from) return out
    const doc = tr.before
    const $a = doc.resolve(d.from)
    if ($a.parent.isTextblock && $a.sameParent(doc.resolve(d.toA)) && doc.textBetween(d.from, d.toA)) {
      out.push({ pos: d.toB > d.from ? d.toB : d.from, from: d.from, to: d.toA, content: doc.slice(d.from, d.toA).content })
    }
    return out
  }
  tr.steps.forEach((_step, i) => {
    const doc = tr.docs[i]!
    tr.mapping.maps[i]!.forEach((from, to, newFrom) => {
      if (to <= from) return
      const $a = doc.resolve(from)
      if (!$a.parent.isTextblock || !$a.sameParent(doc.resolve(to)) || !doc.textBetween(from, to)) return
      out.push({ pos: tr.mapping.slice(i + 1).map(newFrom, -1), from, to, content: doc.slice(from, to).content })
    })
  })
  return out
}

/**
 * 输入动画：
 * - 新插入的字符临时包一层 Decoration，CSS 动画结束后移除；
 * - 删除的字符在原位置留一个只读残影 widget，淡出、模糊并把宽度收到 0，后面的文字和光标随之补位。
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
    let composing: { from: number; to: number } | null = null

    const deco = (from: number, to: number, style: TypingStyle, m: ResolvedMotion) => {
      const id = ++seq
      queue.push({ id, ms: m.typing.duration })
      return Decoration.inline(
        from,
        to,
        {
          class: `ink-typed ink-typed-${style}`,
          style: `--ink-typed-dur:${m.typing.duration}ms;--ink-typed-ease:${ENTER_EASE}`,
          'data-ink-typed': String(id),
        },
        { id },
      )
    }

    /**
     * side 的选择决定残影能否活过后续删除：DecorationSet 映射时，widget 落在删除区间端点且关联方向朝向被删一侧就会被丢弃。
     * 退格（继续向左删）→ side 为正；向前删除（继续向右删）→ side 为负。
     * 同一位置的多个残影按 side 排序：退格时越新的越靠左，向前删除时越新的越靠右。
     */
    const ghost = (pos: number, content: Fragment, backward: boolean, m: ResolvedMotion) => {
      const id = ++seq
      const side = backward ? 1e8 - id : -1e8 + id
      const ms = m.typing.duration
      queue.push({ id, ms })
      return Decoration.widget(
        pos,
        (view) => {
          const el = document.createElement('span')
          el.className = 'ink-erased'
          el.contentEditable = 'false'
          el.setAttribute('aria-hidden', 'true')
          el.appendChild(DOMSerializer.fromSchema(view.state.schema).serializeFragment(content))
          // widget 内部的 DOM 变化 PM 会忽略，可以直接做 WAAPI
          requestAnimationFrame(() => {
            if (!el.isConnected) return
            const w = el.getBoundingClientRect().width
            el.animate(
              [
                { width: `${w}px`, opacity: 1, filter: 'blur(0px)', transform: 'none' },
                { width: '0px', opacity: 0, filter: 'blur(3px)', transform: 'translateY(-0.2em)' },
              ],
              { duration: ms, easing: EXIT_EASE, fill: 'forwards' },
            )
          })
          return el
        },
        { id, side, ignoreSelection: true, key: `ink-erased-${id}` },
      )
    }

    return [
      new Plugin<DecorationSet>({
        key: typingKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set, oldState) {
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
            const add: Decoration[] = []
            const total = ranges.reduce((n, [f, t]) => n + (t - f), 0)
            if (total && total <= maxChars) {
              for (const [f, t] of ranges) if (tr.doc.textBetween(f, t)) add.push(deco(f, t, m.typing.style, m))
            }
            const dels = deletedRanges(tr)
            if (dels.reduce((n, d) => n + d.content.size, 0) <= maxChars) {
              const head = oldState.selection.head
              for (const d of dels) add.push(ghost(d.pos, d.content, head >= d.to, m))
            }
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
