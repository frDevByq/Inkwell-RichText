import { autoUpdate, flip, FloatingPortal, offset, shift, size, useFloating } from '@floating-ui/react'
import { AnimatePresence, motion } from 'motion/react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useInkwell, useSlashMenu } from '../context'
import { Ripple } from '../Ripple'
import type { InkSlashCommand } from './store'
import s from './SlashMenu.module.css'

/** 默认斜杠菜单；可通过 <Inkwell.Root components={{ SlashMenu }}> 替换 */
export function SlashMenu() {
  const { open, items, index, rect, query, select, highlight } = useSlashMenu()
  const { root, motion: m } = useInkwell()
  const listRef = useRef<HTMLDivElement | null>(null)
  // 单一高亮块：放在滚动列表里、按选中项的 offsetTop/offsetHeight 弹簧移动，避免被条目的 overflow 裁掉
  const [hl, setHl] = useState<{ y: number; h: number } | null>(null)

  const { refs, floatingStyles } = useFloating({
    open,
    placement: 'bottom-start',
    strategy: 'fixed',
    transform: false,
    middleware: [
      offset(8),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ availableHeight, elements }) {
          elements.floating.style.maxHeight = `${Math.min(360, availableHeight)}px`
        },
      }),
    ],
    whileElementsMounted: autoUpdate,
  })

  useLayoutEffect(() => {
    if (rect) refs.setPositionReference({ getBoundingClientRect: () => rect() ?? new DOMRect() })
  }, [rect, refs])

  useLayoutEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)
    if (!el) return setHl(null)
    setHl({ y: el.offsetTop, h: el.offsetHeight })
    el.scrollIntoView({ block: 'nearest' })
  }, [index, items, open])

  const groups = useMemo(() => {
    const out: { name: string; items: { item: InkSlashCommand; i: number }[] }[] = []
    items.forEach((item, i) => {
      const name = query ? '' : (item.group ?? '')
      const g = out.find((x) => x.name === name)
      if (g) g.items.push({ item, i })
      else out.push({ name, items: [{ item, i }] })
    })
    return out
  }, [items, query])

  const spring = m.enabled ? { type: 'spring' as const, ...m.spring } : { duration: 0 }

  return (
    <FloatingPortal root={root}>
      <AnimatePresence>
        {open && (
          <motion.div
            ref={refs.setFloating}
            className={s.menu}
            style={{ ...floatingStyles, transformOrigin: 'top left' }}
            data-ink-slash-menu=""
            initial={{ opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -2, transition: { duration: m.enabled ? 0.12 * m.timeScale : 0 } }}
            transition={spring}
            onMouseDown={(e) => e.preventDefault()}
          >
            <div ref={listRef} className={s.list} role="listbox" aria-label="插入块">
              {hl && items.length > 0 && (
                <motion.div
                  className={s.highlight}
                  initial={false}
                  animate={{ y: hl.y, height: hl.h }}
                  transition={spring}
                />
              )}
              {items.length === 0 ? (
                <div className={s.empty}>没有匹配「{query}」的指令</div>
              ) : (
                groups.map((g) => (
                  <div key={g.name || '_'} role="group" className={s.section}>
                    {g.name && <div className={s.group}>{g.name}</div>}
                    {g.items.map(({ item, i }) => (
                      <motion.div
                        key={item.id}
                        role="option"
                        aria-selected={i === index}
                        data-index={i}
                        className={s.item}
                        onMouseMove={(e) => {
                          // 菜单出现在静止的鼠标下方时，浏览器会补发 movement 为 0 的 mousemove，忽略它
                          if (e.movementX || e.movementY) highlight(i)
                        }}
                        onClick={() => select(i)}
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ ...spring, delay: m.enabled ? Math.min(i, 10) * 0.016 * m.timeScale : 0 }}
                      >
                        <Ripple />
                        <span className={s.icon}>{item.icon}</span>
                        <span className={s.title}>{item.title}</span>
                        {(item.shortcut ?? item.description) && (
                          <span className={item.shortcut ? s.shortcut : s.desc}>{item.shortcut ?? item.description}</span>
                        )}
                      </motion.div>
                    ))}
                  </div>
                ))
              )}
            </div>
            <div className={s.footer} aria-hidden>
              <span><kbd>↑</kbd><kbd>↓</kbd>选择</span>
              <span><kbd>↵</kbd>插入</span>
              <span><kbd>esc</kbd>关闭</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </FloatingPortal>
  )
}
