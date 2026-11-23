import { TextSelection } from '@tiptap/pm/state'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { type CSSProperties, useEffect, useId, useMemo, useState } from 'react'
import { useInkwell } from '../context'
import s from './Outline.module.css'

export interface OutlineItem {
  /** 块 ID */
  id: string
  level: number
  text: string
  pos: number
}

export interface InkwellOutlineProps {
  /** 收录的标题级别，默认 1–3 */
  levels?: number[]
  /** 判定「当前标题」的视口顶部偏移，px；有吸顶栏时调大 */
  offset?: number
  title?: string | null
  className?: string
  style?: CSSProperties
}

/** 读取文档标题（依赖块 ID 作为稳定 key，增删改标题时条目动画过渡） */
export function useOutline(levels: number[] = [1, 2, 3]): OutlineItem[] {
  const { editor } = useInkwell()
  const key = levels.join(',')
  const read = () => {
    const out: OutlineItem[] = []
    editor.state.doc.forEach((node, pos) => {
      if (node.type.name !== 'heading' || !levels.includes(node.attrs.level as number)) return
      out.push({ id: (node.attrs.id as string | null) ?? `p${pos}`, level: node.attrs.level as number, text: node.textContent, pos })
    })
    return out
  }
  const [items, setItems] = useState(read)
  useEffect(() => {
    let last = JSON.stringify(read())
    const on = () => {
      const next = read()
      const str = JSON.stringify(next)
      if (str !== last) {
        last = str
        setItems(next)
      }
    }
    on()
    editor.on('update', on)
    editor.on('create', on)
    // 块 ID 在 appendTransaction 里分配，不一定触发 update
    editor.on('transaction', on)
    return () => {
      editor.off('update', on)
      editor.off('create', on)
      editor.off('transaction', on)
    }
    // biome-ignore lint: levels 用 key 比较
  }, [editor, key])
  return items
}

/** 大纲：标题列表、当前位置指示（弹簧滑动）、点击跳转 */
export function Outline({ levels = [1, 2, 3], offset = 96, title = '大纲', className, style }: InkwellOutlineProps) {
  const { editor, motion: m } = useInkwell()
  const items = useOutline(levels)
  const [active, setActive] = useState<string | null>(null)
  const group = useId()
  const minLevel = useMemo(() => Math.min(...items.map((i) => i.level), 6), [items])

  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      let cur: string | null = null
      for (const it of items) {
        const dom = editor.view.nodeDOM(it.pos)
        if (!(dom instanceof HTMLElement)) continue
        if (dom.getBoundingClientRect().top - offset <= 1) cur = it.id
        else break
      }
      setActive(cur ?? items[0]?.id ?? null)
    }
    const on = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', on, true)
    window.addEventListener('resize', on)
    return () => {
      window.removeEventListener('scroll', on, true)
      window.removeEventListener('resize', on)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [editor, items, offset])

  const go = (it: OutlineItem) => {
    const dom = editor.view.nodeDOM(it.pos)
    if (!(dom instanceof HTMLElement)) return
    const top = dom.getBoundingClientRect().top + window.scrollY - offset + 8
    window.scrollTo({ top, behavior: m.enabled ? 'smooth' : 'auto' })
    const { state } = editor
    const end = it.pos + 1 + (state.doc.nodeAt(it.pos)?.content.size ?? 0)
    editor.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, end)))
    ;(editor.view.dom as HTMLElement).focus({ preventScroll: true })
    setActive(it.id)
  }

  const spring = m.enabled ? { type: 'spring' as const, ...m.spring } : { duration: 0 }

  return (
    <nav className={className ? `${s.outline} ${className}` : s.outline} style={style} aria-label={title ?? '大纲'}>
      {title && <div className={s.title}>{title}</div>}
      {items.length === 0 ? (
        <div className={s.empty}>添加标题后会出现在这里</div>
      ) : (
        <LayoutGroup id={group}>
          <ul className={s.list}>
            <AnimatePresence initial={false}>
              {items.map((it) => (
                <motion.li
                  key={it.id}
                  layout="position"
                  className={s.item}
                  style={{ paddingLeft: `${(it.level - minLevel) * 12 + 10}px` }}
                  data-active={active === it.id || undefined}
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -6, transition: { duration: m.enabled ? 0.12 * m.timeScale : 0 } }}
                  transition={spring}
                >
                  {active === it.id && <motion.span layoutId="bar" className={s.bar} transition={spring} />}
                  <button type="button" className={s.link} onClick={() => go(it)} title={it.text}>
                    {it.text || <span className={s.untitled}>无标题</span>}
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </LayoutGroup>
      )}
    </nav>
  )
}
