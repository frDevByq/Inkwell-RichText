import { isSettled, stepSpring, type SpringState } from '@inkwell/core'
import { useEffect, useRef } from 'react'
import { useInkwell } from './context'

/** pin：细竖线两端各一个圆点；bar：普通竖线 */
export type CaretShape = 'pin' | 'bar'

/**
 * 自定义光标：原生光标透明，覆盖层按 coordsAtPos 弹簧跟随。
 * 每帧重新测量目标，所以块在做 FLIP 动画、滚动、缩放时光标也能贴住文字。
 * 纵向速度越大竖线越长（只改高度，不用 scaleY，两端圆点始终是正圆）。
 * 停顿后进入「合拢」待机动画：竖线向中心收拢、两端圆点相向靠拢合成一颗墨点，再弹性张开（见 content.css）。
 */
export function Caret({ host, shape = 'pin' }: { host: HTMLElement; shape?: CaretShape }) {
  const { editor, motion } = useInkwell()
  const ref = useRef<HTMLDivElement>(null)
  const motionRef = useRef(motion)
  motionRef.current = motion

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const view = editor.view
    const sx: SpringState = { x: 0, v: 0 }
    const sy: SpringState = { x: 0, v: 0 }
    const sh: SpringState = { x: 0, v: 0 }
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
        const e = n instanceof Element ? n : n?.parentElement
        const typed = e?.closest('.ink-typed')
        if (typed) return Number.parseFloat(getComputedStyle(typed).top) || 0
      }
      return 0
    }

    const measure = () => {
      if (editor.isDestroyed || !view.hasFocus()) return null
      const sel = view.state.selection
      if (!sel.empty) return null
      try {
        const c = view.coordsAtPos(sel.head)
        const hr = host.getBoundingClientRect()
        return { x: c.left - hr.left, y: c.top - hr.top - typedOffset(sel.head), h: Math.max(c.bottom - c.top, 8) }
      } catch {
        return null
      }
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
          sx.x = t.x; sy.x = t.y; sh.x = t.h
          sx.v = sy.v = sh.v = 0
        } else {
          const dt = last ? (now - last) / 1000 : 1 / 60
          stepSpring(sx, t.x, m.caret, dt)
          stepSpring(sy, t.y, m.caret, dt)
          stepSpring(sh, t.h, m.caret, dt)
          settled = isSettled(sx, t.x, 0.1) && isSettled(sy, t.y, 0.1) && isSettled(sh, t.h, 0.1)
        }
        shown = true
        const stretch = m.enabled ? 1 + Math.min(Math.abs(sy.v) / 2400, 0.35) : 1
        const h = sh.x * stretch
        el.style.height = `${h}px`
        el.style.setProperty('--h', `${h}px`)
        el.style.transform = `translate3d(${sx.x}px, ${sy.x - (h - sh.x) / 2}px, 0)`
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
      window.removeEventListener('resize', kick)
      window.removeEventListener('scroll', kick, true)
    }
  }, [editor, host])

  return (
    <div ref={ref} className="ink-caret" data-shape={shape} aria-hidden>
      <span className="ink-caret-line" />
      <span className="ink-caret-dot ink-caret-dot-top" />
      <span className="ink-caret-dot ink-caret-dot-bottom" />
    </div>
  )
}
