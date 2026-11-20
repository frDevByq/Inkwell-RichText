import { isSettled, stepSpring, type SpringState } from '@inkwell/core'
import { useEffect, useRef } from 'react'
import { useInkwell } from './context'

export type CaretShape = 'bar' | 'block'

const BAR_WIDTH = 2

/**
 * 自定义光标：原生光标透明，覆盖层按 coordsAtPos 弹簧跟随。
 * 每帧重新测量目标，所以块在做 FLIP 动画、滚动、缩放时光标也能贴住文字。
 * 纵向速度越大越被拉长；停顿后呼吸闪烁。
 * block 形状的宽度取光标后一个字符的实际宽度（中英文、空格各不相同），行尾按 0.6em 估算。
 */
export function Caret({ host, shape = 'block' }: { host: HTMLElement; shape?: CaretShape }) {
  const { editor, motion } = useInkwell()
  const ref = useRef<HTMLDivElement>(null)
  const motionRef = useRef(motion)
  motionRef.current = motion
  const glyphRef = useRef<HTMLSpanElement>(null)
  const shapeRef = useRef(shape)
  shapeRef.current = shape

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const view = editor.view
    const sx: SpringState = { x: 0, v: 0 }
    const sy: SpringState = { x: 0, v: 0 }
    const sh: SpringState = { x: 0, v: 0 }
    const sw: SpringState = { x: BAR_WIDTH, v: 0 }
    let raf = 0
    let last = 0
    let until = 0
    let shown = false

    /** 光标旁边的字符若正在做上浮动画，coordsAtPos 会带上它的 top 偏移；扣掉，让光标贴住行而不随字符漂移 */
    const typedOffset = (pos: number) => {
      const { node, offset } = view.domAtPos(pos)
      const near =
        node.nodeType === Node.TEXT_NODE ? [node.parentElement] : [node.childNodes[offset - 1], node.childNodes[offset]]
      for (const n of near) {
        const el = n instanceof Element ? n : n?.parentElement
        const typed = el?.closest('.ink-typed')
        if (typed) return Number.parseFloat(getComputedStyle(typed).top) || 0
      }
      return 0
    }

    /** 方块下的字符：宽度、字符本身、所在元素（取字体用） */
    const blockInfo = (head: number, left: number, top: number): { w: number; ch: string; el: Element | null } => {
      const after = view.state.doc.resolve(head).nodeAfter
      if (after?.isText && after.text) {
        const ch = Array.from(after.text)[0]!
        const n = view.coordsAtPos(head + ch.length, -1)
        // 同一行才算；折行时下一个字符在下一行
        if (Math.abs(n.top - top) < 2 && n.left > left) {
          const { node, offset } = view.domAtPos(head + ch.length)
          const owner = node.nodeType === Node.TEXT_NODE ? node : (node.childNodes[offset - 1] ?? node)
          const el = owner instanceof Element ? owner : owner.parentElement
          return { w: n.left - left, ch, el }
        }
      }
      const { node } = view.domAtPos(head)
      const el = node instanceof Element ? node : node.parentElement
      return { w: 0.6 * (el ? Number.parseFloat(getComputedStyle(el).fontSize) : 16), ch: '', el: null }
    }

    const measure = () => {
      if (editor.isDestroyed || !view.hasFocus()) return null
      const sel = view.state.selection
      if (!sel.empty) return null
      try {
        const c = view.coordsAtPos(sel.head)
        const hr = host.getBoundingClientRect()
        const dy = typedOffset(sel.head)
        const b = shapeRef.current === 'block' ? blockInfo(sel.head, c.left, c.top) : null
        return {
          x: c.left - hr.left,
          y: c.top - hr.top - dy,
          h: Math.max(c.bottom - c.top, 8),
          w: b ? b.w : BAR_WIDTH,
          ch: b?.ch ?? '',
          el: b?.el ?? null,
        }
      } catch {
        return null
      }
    }

    // 反色字形：固定画在目标字符的位置，方块（overflow: hidden）只负责裁剪，
    // 所以滑动中看到的是方块「盖上」字符，而不是字形被拖着走
    const glyph = glyphRef.current!
    let glyphFont = ''
    const paintGlyph = (t: { x: number; y: number; h: number; ch: string; el: Element | null }, cx: number, cy: number) => {
      if (glyph.textContent !== t.ch) glyph.textContent = t.ch
      if (!t.ch || !t.el) return
      const cs = getComputedStyle(t.el)
      const font = `${cs.fontStyle}|${cs.fontWeight}|${cs.fontSize}|${cs.fontFamily}|${cs.letterSpacing}`
      if (font !== glyphFont) {
        glyphFont = font
        Object.assign(glyph.style, {
          fontStyle: cs.fontStyle,
          fontWeight: cs.fontWeight,
          fontSize: cs.fontSize,
          fontFamily: cs.fontFamily,
          letterSpacing: cs.letterSpacing,
        })
      }
      glyph.style.lineHeight = `${t.h}px`
      glyph.style.transform = `translate(${t.x - cx}px, ${t.y - cy}px)`
    }

    const frame = (now: number) => {
      raf = 0
      const m = motionRef.current
      const t = measure()
      let settled = true
      if (!t) {
        shown = false
        el.removeAttribute('data-visible')
      } else {
        if (!shown || !m.enabled) {
          sx.x = t.x; sy.x = t.y; sh.x = t.h; sw.x = t.w
          sx.v = sy.v = sh.v = sw.v = 0
        } else {
          const dt = last ? (now - last) / 1000 : 1 / 60
          stepSpring(sx, t.x, m.caret, dt)
          stepSpring(sy, t.y, m.caret, dt)
          stepSpring(sh, t.h, m.caret, dt)
          stepSpring(sw, t.w, m.caret, dt)
          settled =
            isSettled(sx, t.x, 0.1) && isSettled(sy, t.y, 0.1) && isSettled(sh, t.h, 0.1) && isSettled(sw, t.w, 0.1)
        }
        shown = true
        const stretch = m.enabled ? 1 + Math.min(Math.abs(sy.v) / 2400, 0.35) : 1
        el.style.height = `${sh.x}px`
        el.style.width = `${Math.max(sw.x, 1)}px`
        paintGlyph(t, sx.x, sy.x)
        el.style.transform = `translate3d(${sx.x}px, ${sy.x}px, 0) scaleY(${stretch})`
        el.setAttribute('data-visible', '')
      }
      last = now
      if (now < until || !settled) raf = requestAnimationFrame(frame)
      else if (shown && m.caret.blink) el.setAttribute('data-idle', '')
    }

    const kick = () => {
      until = performance.now() + 1000 * motionRef.current.timeScale
      el.removeAttribute('data-idle')
      if (!raf) {
        last = 0
        raf = requestAnimationFrame(frame)
      }
    }

    editor.on('transaction', kick)
    editor.on('focus', kick)
    editor.on('blur', kick)
    view.dom.addEventListener('ink-caret-kick', kick)
    window.addEventListener('resize', kick)
    window.addEventListener('scroll', kick, true)
    // 布局变化（样式、字体加载、宿主容器尺寸）不一定伴随事务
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
      view.dom.removeEventListener('ink-caret-kick', kick)
      window.removeEventListener('resize', kick)
      window.removeEventListener('scroll', kick, true)
    }
  }, [editor, host])

  // 形状变化时重新测量
  useEffect(() => {
    editor.view.dom.dispatchEvent(new Event('ink-caret-kick'))
  }, [shape, editor])

  return (
    <div ref={ref} className="ink-caret" data-shape={shape} aria-hidden>
      <span ref={glyphRef} className="ink-caret-glyph" />
    </div>
  )
}
