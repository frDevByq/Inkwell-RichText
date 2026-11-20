import { resolveMotion } from '@inkwell/core'
import { motion, type HTMLMotionProps } from 'motion/react'
import { useContext, useEffect, useRef, useState } from 'react'
import { InkwellContext } from './context'
import s from './Ripple.module.css'

const fallbackMotion = resolveMotion()

interface Wave {
  id: number
  x: number
  y: number
  size: number
  released: boolean
}

export interface RippleProps {
  color?: string
  opacity?: number
}

/** 放进任意 position: relative 的元素里，监听父元素的按下事件产生波纹 */
export function Ripple({ color = 'currentColor', opacity = 0.12 }: RippleProps) {
  const m = useContext(InkwellContext)?.motion ?? fallbackMotion
  const ref = useRef<HTMLSpanElement>(null)
  const [waves, setWaves] = useState<Wave[]>([])

  useEffect(() => {
    const parent = ref.current?.parentElement
    if (!parent || !m.enabled) return
    let seq = 0
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return
      const r = parent.getBoundingClientRect()
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      const size = 2 * Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y))
      setWaves((w) => [...w, { id: ++seq, x, y, size, released: false }])
    }
    const up = () => setWaves((w) => (w.some((x) => !x.released) ? w.map((x) => ({ ...x, released: true })) : w))
    parent.addEventListener('pointerdown', down)
    for (const t of ['pointerup', 'pointerleave', 'pointercancel']) parent.addEventListener(t, up)
    return () => {
      parent.removeEventListener('pointerdown', down)
      for (const t of ['pointerup', 'pointerleave', 'pointercancel']) parent.removeEventListener(t, up)
    }
  }, [m.enabled])

  return (
    <span ref={ref} className={s.layer} aria-hidden>
      {waves.map((w) => (
        <motion.span
          key={w.id}
          className={s.wave}
          style={{ left: w.x - w.size / 2, top: w.y - w.size / 2, width: w.size, height: w.size, background: color }}
          initial={{ scale: 0, opacity }}
          animate={{ scale: 1, opacity: w.released ? 0 : opacity }}
          transition={{
            scale: { type: 'spring', stiffness: m.spring.stiffness * 0.6, damping: m.spring.damping * 1.4 },
            opacity: { duration: 0.5 * m.timeScale, ease: 'easeOut' },
          }}
          onAnimationComplete={() => w.released && setWaves((ws) => ws.filter((x) => x.id !== w.id))}
        />
      ))}
    </span>
  )
}

export type PressableProps = HTMLMotionProps<'button'> & { rippleColor?: string }

/** 带波纹和按下缩放的按钮，无外观样式，由宿主决定 */
export function Pressable({ className, children, rippleColor, ...rest }: PressableProps) {
  const m = useContext(InkwellContext)?.motion ?? fallbackMotion
  return (
    <motion.button
      type="button"
      className={className ? `${s.pressable} ${className}` : s.pressable}
      whileTap={m.enabled ? { scale: 0.97 } : undefined}
      transition={{ type: 'spring', ...m.spring }}
      {...rest}
    >
      <Ripple color={rippleColor} />
      {children as React.ReactNode}
    </motion.button>
  )
}
