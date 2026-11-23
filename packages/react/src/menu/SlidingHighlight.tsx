import { motion } from 'motion/react'
import { type RefObject, useLayoutEffect, useState } from 'react'
import { useInkwell } from '../context'

interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface SlidingHighlightProps {
  /** 列表容器：需是定位元素（relative / fixed / absolute），滚动时高亮随内容移动 */
  container: RefObject<HTMLElement | null>
  /** 当前项，对应条目上的 data-index；null / 负数时隐藏 */
  index: number | null
  className?: string
  /** 附加到高亮块上的 data 属性，便于按状态着色（例如危险项） */
  tone?: string
}

/**
 * 菜单的单一高亮块：放在列表容器里、作为条目的兄弟节点，按目标项的 offset 弹簧移动。
 * 不放进条目内部，避免被条目的 overflow 裁掉（layoutId 方案在跨项移动时会被裁）。
 * 条目需 position: relative 才能盖在高亮块之上。
 */
export function SlidingHighlight({ container, index, className, tone }: SlidingHighlightProps) {
  const { motion: m } = useInkwell()
  const [box, setBox] = useState<Box | null>(null)

  // 每次渲染都测一次：列表过滤、分组变化、字体加载都可能改变位置；值不变时不触发更新
  useLayoutEffect(() => {
    const el = index == null || index < 0 ? null : container.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)
    const next = el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null
    setBox((b) => (b && next && b.x === next.x && b.y === next.y && b.w === next.w && b.h === next.h ? b : next))
  })

  if (!box) return null
  const spring = m.enabled ? { type: 'spring' as const, ...m.spring } : { duration: 0 }
  return (
    <motion.div
      aria-hidden
      className={className}
      data-tone={tone}
      style={{ position: 'absolute', top: 0, left: 0, pointerEvents: 'none' }}
      // 首次出现直接落位并淡入，之后在条目间滑动
      initial={{ x: box.x, y: box.y, width: box.w, height: box.h, opacity: 0 }}
      animate={{ x: box.x, y: box.y, width: box.w, height: box.h, opacity: 1 }}
      transition={{ ...spring, opacity: m.enabled ? { duration: 0.12 * m.timeScale } : { duration: 0 } }}
    />
  )
}
