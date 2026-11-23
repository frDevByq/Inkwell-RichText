import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Mapping } from '@tiptap/pm/transform'
import type { EditorView } from '@tiptap/pm/view'
import type { ResolvedMotion } from '../motion'
import { springEasing } from '../spring'

export interface FlipOptions {
  getMotion: () => ResolvedMotion
  /** 超过此块数整体不做布局动画 */
  maxBlocks: number
  /** 单次变化超过此块数整体不做布局动画 */
  maxChanged: number
}

interface Snap {
  pos: number
  /** 块 ID：拖拽移动（删除 + 插入）后仍能对上同一个块 */
  id: string | null
  size: number
  dom: HTMLElement
  rect: DOMRect
}


export const flipKey = new PluginKey('inkFlip')

/**
 * 编辑器级 FLIP：事务前记录视口内顶层块的位置，DOM 更新后反向 transform，再用弹簧回到原位。
 * 新块淡入，删除的块用快照克隆淡出。
 *
 * 注意：只用 Web Animations API，绝不写 ProseMirror 管理元素的 style 属性——
 * 属性变化会被 PM 的 MutationObserver 当成外部 DOM 修改而重绘节点，动画随之丢失。
 */
export const InkFlip = Extension.create<FlipOptions>({
  name: 'inkFlip',

  addOptions() {
    return { getMotion: () => ({}) as ResolvedMotion, maxBlocks: 3000, maxChanged: 50 }
  },

  addProseMirrorPlugins() {
    const { getMotion, maxBlocks, maxChanged } = this.options
    let view: EditorView | null = null
    let pending: { snaps: Snap[]; mapping: Mapping; at: number } | null = null
    const running = new Map<HTMLElement, Animation>()
    let curve: { key: string; easing: string; duration: number } | null = null

    const stop = (el: HTMLElement) => {
      running.get(el)?.cancel()
      running.delete(el)
    }

    const run = (el: HTMLElement, keyframes: Keyframe[], m: ResolvedMotion) => {
      if (typeof el.animate !== 'function') return
      const key = JSON.stringify(m.spring)
      if (curve?.key !== key) curve = { key, ...springEasing(m.spring) }
      const a = el.animate(keyframes, { duration: curve.duration, easing: curve.easing })
      running.set(el, a)
      a.onfinish = a.oncancel = () => {
        if (running.get(el) === a) running.delete(el)
      }
    }

    const snapshot = (v: EditorView): Snap[] => {
      const doc = v.state.doc
      if (doc.childCount > maxBlocks) return []
      const vh = window.innerHeight
      const snaps: Snap[] = []
      doc.forEach((node, pos) => {
        const dom = v.nodeDOM(pos)
        if (!(dom instanceof HTMLElement)) return
        const rect = dom.getBoundingClientRect()
        if (rect.bottom < -vh * 0.5 || rect.top > vh * 1.5) return
        snaps.push({ pos, id: (node.attrs.id as string | null) ?? null, size: node.nodeSize, dom, rect })
      })
      return snaps
    }

    const play = (v: EditorView, snaps: Snap[], mapping: Mapping) => {
      const m = getMotion()
      const host = v.dom.parentElement
      const moved: { snap: Snap; dom: HTMLElement }[] = []
      const removed: Snap[] = []
      const seen = new Set<HTMLElement>()
      const byId = new Map<string, number>()
      v.state.doc.forEach((node, pos) => {
        const id = node.attrs.id as string | null
        if (id) byId.set(id, pos)
      })

      for (const s of snaps) {
        const idPos = s.id ? byId.get(s.id) : undefined
        if (idPos !== undefined) {
          const dom = v.nodeDOM(idPos)
          if (dom instanceof HTMLElement && dom.parentElement === v.dom && !seen.has(dom)) {
            seen.add(dom)
            moved.push({ snap: s, dom })
            continue
          }
        }
        const content = mapping.mapResult(s.pos + 1, 1)
        if (content.deletedAcross && !s.dom.isConnected) {
          removed.push(s)
          continue
        }
        const r = mapping.mapResult(s.pos, 1)
        const dom = v.nodeDOM(r.pos)
        if (!(dom instanceof HTMLElement) || dom.parentElement !== v.dom || seen.has(dom)) continue
        seen.add(dom)
        moved.push({ snap: s, dom })
      }

      const vh = window.innerHeight
      const added: HTMLElement[] = []
      if (snaps.length) {
        for (const el of Array.from(v.dom.children) as HTMLElement[]) {
          if (seen.has(el) || el.classList.contains('ink-ghost')) continue
          const r = el.getBoundingClientRect()
          if (r.bottom >= 0 && r.top <= vh) added.push(el)
        }
      }

      for (const { dom } of moved) stop(dom)

      const jobs: (() => void)[] = []
      for (const { snap, dom } of moved) {
        const r = dom.getBoundingClientRect()
        const dx = snap.rect.left - r.left
        const dy = snap.rect.top - r.top
        // 元素被替换（如段落 → 标题）：按高度比做字号插值
        const replaced = snap.dom !== dom && Math.abs(snap.rect.height - r.height) > 1 && r.height > 0
        const scale = replaced ? Math.min(2, Math.max(0.5, snap.rect.height / r.height)) : 1
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && scale === 1) continue
        jobs.push(() =>
          run(
            dom,
            [
              { transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${scale})` },
              { transformOrigin: '0 0', transform: 'none' },
            ],
            m,
          ),
        )
      }
      for (const el of added) {
        stop(el)
        jobs.push(() =>
          run(el, [{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], m),
        )
      }
      if (host && removed.length) {
        const hr = host.getBoundingClientRect()
        for (const s of removed) {
          jobs.push(() => {
            const ghost = s.dom.cloneNode(true) as HTMLElement
            ghost.classList.add('ink-ghost')
            ghost.removeAttribute('contenteditable')
            Object.assign(ghost.style, {
              position: 'absolute',
              left: `${s.rect.left - hr.left}px`,
              top: `${s.rect.top - hr.top}px`,
              width: `${s.rect.width}px`,
              margin: '0',
              pointerEvents: 'none',
              transform: '',
            })
            host.appendChild(ghost)
            if (typeof ghost.animate !== 'function') return ghost.remove()
            const a = ghost.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(0.98)' }], {
              duration: 180 * m.timeScale,
              easing: 'ease-out',
            })
            a.onfinish = a.oncancel = () => ghost.remove()
          })
        }
      }
      if (jobs.length > maxChanged) return
      for (const j of jobs) j()
    }

    return [
      new Plugin({
        key: flipKey,
        filterTransaction(tr) {
          if (!view || !tr.docChanged || tr.getMeta('inkNoLayout')) return true
          const m = getMotion()
          if (!m.layout?.enabled) return true
          if (!pending || performance.now() - pending.at > 100) {
            pending = { snaps: snapshot(view), mapping: new Mapping(), at: performance.now() }
          }
          pending.mapping.appendMapping(tr.mapping)
          return true
        },
        view(v) {
          view = v
          return {
            update(v) {
              if (!pending) return
              const p = pending
              pending = null
              if (p.snaps.length) play(v, p.snaps, p.mapping)
            },
            destroy() {
              view = null
              for (const el of running.keys()) stop(el)
            },
          }
        },
      }),
    ]
  },
})
