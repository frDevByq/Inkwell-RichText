import { isSettled, stepSpring, type SpringConfig, type SpringState } from '@inkwell/core'
import { NodeSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { useEffect, useRef } from 'react'
import { useInkwell } from './context'

interface Box {
  x: number
  y: number
  w: number
  h: number
}

interface Line {
  el: HTMLDivElement
  x: SpringState
  y: SpringState
  w: SpringState
  h: SpringState
  o: SpringState
  target: Box
  dying: boolean
}

const spring = (x: number): SpringState => ({ x, v: 0 })

/**
 * 选区按行测量：每个文本块取 Range.getClientRects()，按行合并，纵向撑满行高，
 * 这样多行选区是连续的色带而不是一条条细缝。只测视口附近的块。
 */
function measureLines(view: EditorView, from: number, to: number, origin: DOMRect): Box[] {
  const vh = window.innerHeight
  const out: Box[] = []
  view.state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true
    // 代码块有不透明背景，会盖住正文下方的覆盖层；它内部用原生选区（content.css 里着色）
    if (node.type.spec.code) return false
    const dom = view.nodeDOM(pos)
    if (!(dom instanceof HTMLElement)) return false
    const br = dom.getBoundingClientRect()
    if (br.bottom < -vh || br.top > vh * 2) return false
    const lh = Number.parseFloat(getComputedStyle(dom).lineHeight) || br.height
    const start = Math.max(from, pos + 1)
    const end = Math.min(to, pos + node.nodeSize - 1)
    const rows: Box[] = []
    if (end > start) {
      const a = view.domAtPos(start)
      const b = view.domAtPos(end)
      const range = document.createRange()
      range.setStart(a.node, a.offset)
      range.setEnd(b.node, b.offset)
      for (const r of range.getClientRects()) {
        if (r.width < 0.5 || r.height < 0.5) continue
        const row = rows.find((x) => r.top < x.y + x.h && r.bottom > x.y)
        if (row) {
          const right = Math.max(row.x + row.w, r.right)
          row.x = Math.min(row.x, r.left)
          row.w = right - row.x
          const bottom = Math.max(row.y + row.h, r.bottom)
          row.y = Math.min(row.y, r.top)
          row.h = bottom - row.y
        } else rows.push({ x: r.left, y: r.top, w: r.width, h: r.height })
      }
    } else if (node.content.size === 0 && from <= pos + 1 && to > pos + 1) {
      // 空行也给一小块，跟原生选区一致
      const c = view.coordsAtPos(pos + 1)
      rows.push({ x: c.left, y: c.top, w: 6, h: c.bottom - c.top })
    }
    for (const r of rows) {
      const h = Math.max(lh, r.h)
      out.push({ x: r.x - origin.left, y: r.y + r.h / 2 - h / 2 - origin.top, w: r.w, h })
    }
    return false
  })
  return out.sort((a, b) => a.y - b.y)
}

/**
 * 自定义选区：原生 ::selection 透明，覆盖层按行绘制色块。
 * 每行的位置、宽高都用弹簧跟随；新增的行从靠近锚点的一侧展开，移除的行向同一侧收拢后淡出。
 * 覆盖层在正文下方，不遮挡文字。
 */
export function Selection({ host }: { host: HTMLElement }) {
  const { editor, motion } = useInkwell()
  const ref = useRef<HTMLDivElement>(null)
  const motionRef = useRef(motion)
  motionRef.current = motion

  useEffect(() => {
    const layer = ref.current
    if (!layer) return
    const view = editor.view
    let lines: Line[] = []
    let raf = 0
    let last = 0
    let until = 0

    const targets = (): { boxes: Box[]; anchor: { x: number; y: number } | null } => {
      const sel = view.state.selection
      if (editor.isDestroyed || !view.hasFocus() || sel.empty || sel instanceof NodeSelection) {
        return { boxes: [], anchor: null }
      }
      try {
        const hr = host.getBoundingClientRect()
        const c = view.coordsAtPos(sel.anchor)
        return {
          boxes: measureLines(view, sel.from, sel.to, hr),
          anchor: { x: c.left - hr.left, y: (c.top + c.bottom) / 2 - hr.top },
        }
      } catch {
        return { boxes: [], anchor: null }
      }
    }

    /** 新增 / 移除的行从哪个 x 展开或收拢：锚点上方的行靠右，下方的靠左，同一行靠锚点 */
    const pivot = (b: Box, anchor: { x: number; y: number } | null) => {
      if (!anchor) return b.x
      if (anchor.y < b.y) return b.x
      if (anchor.y > b.y + b.h) return b.x + b.w
      return Math.min(Math.max(anchor.x, b.x), b.x + b.w)
    }

    let lastAnchor: { x: number; y: number } | null = null

    const sync = (boxes: Box[], anchor: { x: number; y: number } | null, animate: boolean) => {
      if (anchor) lastAnchor = anchor
      const free = new Set(lines.filter((l) => !l.dying))
      for (const b of boxes) {
        let best: Line | null = null
        let dist = Number.POSITIVE_INFINITY
        for (const l of free) {
          const d = Math.abs(l.target.y + l.target.h / 2 - (b.y + b.h / 2))
          if (d < dist && d < Math.max(l.target.h, b.h) * 0.6) {
            best = l
            dist = d
          }
        }
        if (best) {
          free.delete(best)
          best.target = b
          continue
        }
        const el = document.createElement('div')
        el.className = 'ink-selection-line'
        layer.append(el)
        const px = pivot(b, anchor)
        lines.push({
          el,
          x: spring(animate ? px : b.x),
          y: spring(b.y),
          w: spring(animate ? 0 : b.w),
          h: spring(b.h),
          o: spring(animate ? 0 : 1),
          target: b,
          dying: false,
        })
      }
      for (const l of free) {
        l.dying = true
        const px = pivot(l.target, anchor ?? lastAnchor)
        l.target = { ...l.target, x: px, w: 0 }
      }
      if (!animate) {
        for (const l of lines.filter((l) => l.dying)) l.el.remove()
        lines = lines.filter((l) => !l.dying)
      }
    }

    const step = (s: SpringState, to: number, c: SpringConfig, dt: number, animate: boolean) => {
      if (!animate) {
        s.x = to
        s.v = 0
        return true
      }
      stepSpring(s, to, c, dt)
      return isSettled(s, to, 0.1)
    }

    const frame = (now: number) => {
      raf = 0
      const m = motionRef.current
      const { boxes, anchor } = targets()
      sync(boxes, anchor, m.enabled)
      const dt = last ? (now - last) / 1000 : 1 / 60
      let settled = true
      for (const l of lines) {
        const t = l.target
        const fade = { ...m.caret, stiffness: m.caret.stiffness * 0.5 }
        settled = step(l.x, t.x, m.caret, dt, m.enabled) && settled
        settled = step(l.y, t.y, m.caret, dt, m.enabled) && settled
        settled = step(l.w, t.w, m.caret, dt, m.enabled) && settled
        settled = step(l.h, t.h, m.caret, dt, m.enabled) && settled
        const o = l.dying ? 0 : 1
        if (!step(l.o, o, fade, dt, m.enabled) && Math.abs(l.o.x - o) > 0.01) settled = false
        l.el.style.transform = `translate3d(${l.x.x}px, ${l.y.x}px, 0)`
        l.el.style.width = `${Math.max(l.w.x, 0)}px`
        l.el.style.height = `${l.h.x}px`
        l.el.style.opacity = String(Math.min(Math.max(l.o.x, 0), 1))
      }
      // 收拢完、淡出完的行移除
      lines = lines.filter((l) => {
        if (l.dying && (l.o.x < 0.02 || l.w.x < 0.5)) {
          l.el.remove()
          return false
        }
        return true
      })
      last = now
      if (now < until || !settled) raf = requestAnimationFrame(frame)
    }

    const kick = () => {
      until = performance.now() + 600 * motionRef.current.timeScale
      if (!raf) {
        last = 0
        raf = requestAnimationFrame(frame)
      }
    }

    editor.on('transaction', kick)
    editor.on('focus', kick)
    editor.on('blur', kick)
    window.addEventListener('resize', kick)
    window.addEventListener('scroll', kick, true)
    const ro = new ResizeObserver(kick)
    ro.observe(host)
    ro.observe(view.dom)
    kick()
    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf)
      editor.off('transaction', kick)
      editor.off('focus', kick)
      editor.off('blur', kick)
      window.removeEventListener('resize', kick)
      window.removeEventListener('scroll', kick, true)
      for (const l of lines) l.el.remove()
      lines = []
    }
  }, [editor, host])

  return <div ref={ref} className="ink-selection" aria-hidden />
}
