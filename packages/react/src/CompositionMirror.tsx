import { AnimatePresence, motion } from 'motion/react'
import { type CSSProperties, useEffect, useState } from 'react'
import { useInkwell } from './context'

interface Mirror {
  id: number
  text: string
  x: number
  y: number
  h: number
  font: CSSProperties
}

const HL = 'ink-composing'

/**
 * 拼音组字镜像层（技术验证）：
 * - 组字中：用 CSS Custom Highlight 把真实组字文本设为透明（不改 DOM，不打断输入法），
 *   在覆盖层逐字母渲染拼音并做入场动画；
 * - 上屏：镜像层拼音上浮、模糊、淡出，core 的 InkTyping 同时让汉字淡入，形成交叉过渡。
 * 不支持 Highlight API 或组字区跨行时，直接放弃镜像，只保留上屏动画。
 */
export function CompositionMirror({ host }: { host: HTMLElement }) {
  const { editor, motion: m } = useInkwell()
  const [mirror, setMirror] = useState<Mirror | null>(null)

  useEffect(() => {
    if (typeof CSS === 'undefined' || !('highlights' in CSS) || typeof Highlight === 'undefined') return
    const dom = editor.view.dom
    let id = 0
    let active = false
    const clear = () => {
      CSS.highlights.delete(HL)
      setMirror(null)
    }
    const onStart = () => {
      id++
      active = true
    }
    const onUpdate = (e: CompositionEvent) => {
      const data = e.data
      const cid = id
      requestAnimationFrame(() => {
        if (!active || cid !== id) return
        const sel = window.getSelection()
        const node = sel?.focusNode
        if (!data || !node || node.nodeType !== Node.TEXT_NODE || !node.parentElement) return clear()
        const text = (node as Text).data
        const off = sel!.focusOffset
        let start = off - data.length
        if (text.slice(start, off) !== data) start = text.lastIndexOf(data)
        if (start < 0) return clear()
        const range = document.createRange()
        range.setStart(node, start)
        range.setEnd(node, start + data.length)
        const rects = range.getClientRects()
        if (rects.length !== 1) return clear()
        const r = rects[0]!
        const hr = host.getBoundingClientRect()
        const cs = getComputedStyle(node.parentElement)
        CSS.highlights.set(HL, new Highlight(range))
        setMirror({
          id: cid,
          text: data,
          x: r.left - hr.left,
          y: r.top - hr.top,
          h: r.height,
          font: {
            fontFamily: cs.fontFamily,
            fontSize: cs.fontSize,
            fontWeight: cs.fontWeight,
            fontStyle: cs.fontStyle,
            letterSpacing: cs.letterSpacing,
            color: cs.color,
          },
        })
      })
    }
    const onEnd = () => {
      active = false
      clear()
    }
    dom.addEventListener('compositionstart', onStart)
    dom.addEventListener('compositionupdate', onUpdate)
    dom.addEventListener('compositionend', onEnd)
    dom.addEventListener('blur', onEnd)
    return () => {
      dom.removeEventListener('compositionstart', onStart)
      dom.removeEventListener('compositionupdate', onUpdate)
      dom.removeEventListener('compositionend', onEnd)
      dom.removeEventListener('blur', onEnd)
      CSS.highlights.delete(HL)
    }
  }, [editor, host])

  const spring = { type: 'spring' as const, ...m.spring }
  return (
    <AnimatePresence>
      {mirror && (
        <motion.span
          key={mirror.id}
          className="ink-compose"
          style={{ left: mirror.x, top: mirror.y, height: mirror.h, lineHeight: `${mirror.h}px`, ...mirror.font }}
          initial="hidden"
          animate="shown"
          exit="gone"
          variants={{ gone: { transition: { staggerChildren: 0.02 * m.timeScale } } }}
          aria-hidden
        >
          {Array.from(mirror.text).map((ch, i) => (
            <motion.span
              key={i}
              className="ink-compose-letter"
              variants={{
                hidden: { opacity: 0, y: '0.35em', filter: 'blur(2px)' },
                shown: { opacity: 1, y: 0, filter: 'blur(0px)', transition: spring },
                gone: { opacity: 0, y: '-0.5em', filter: 'blur(4px)', transition: { ...spring, opacity: { duration: 0.22 * m.timeScale } } },
              }}
            >
              {ch === ' ' ? ' ' : ch}
            </motion.span>
          ))}
        </motion.span>
      )}
    </AnimatePresence>
  )
}
