import { isSettled, stepSpring, type SpringState } from '@inkwell/core'
import { useEffect, useRef } from 'react'
import { useInkwell } from './context'

/**
 * 自定义光标：原生光标透明，覆盖层按 coordsAtPos 弹簧跟随。
 * 每帧重新测量目标，所以块在做 FLIP 动画、滚动、缩放时光标也能贴住文字。
 * 纵向速度越大越被拉长；停顿后呼吸闪烁。
 */
export function Caret({ host }: { host: HTMLElement }) {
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
    let idleTimer: ReturnType<typeof setTimeout> | undefined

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

    const measure = () => {
      if (editor.isDestroyed || !view.hasFocus()) return null
      const sel = view.state.selection
      if (!sel.empty) return null
      try {
        const c = view.coordsAtPos(sel.head)
        const hr = host.getBoundingClientRect()
        const dy = typedOffset(sel.head)
        return { x: c.left - hr.left, y: c.top - hr.top - dy, h: Math.max(c.bottom - c.top, 8) }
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
        el.style.height = `${sh.x}px`
        el.style.transform = `translate3d(${sx.x}px, ${sy.x}px, 0) scaleY(${stretch})`
        el.setAttribute('data-visible', '')
      }
      last = now
      if (now < until || !settled) raf = requestAnimationFrame(frame)
    }

    const kick = () => {
      until = performance.now() + 1000 * motionRef.current.timeScale
      el.removeAttribute('data-idle')
      // 停止操作 1s 后开始闪烁
      clearTimeout(idleTimer)
      idleTimer = setTimeout(() => {
        if (shown && motionRef.current.caret.blink) el.setAttribute('data-idle', '')
      }, 1000)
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
      clearTimeout(idleTimer)
      editor.off('transaction', kick)
      editor.off('focus', kick)
      editor.off('blur', kick)
      window.removeEventListener('resize', kick)
      window.removeEventListener('scroll', kick, true)
    }
  }, [editor, host])

  return <div ref={ref} className="ink-caret" aria-hidden />
}
