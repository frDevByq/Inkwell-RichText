import {
  autoUpdate,
  flip,
  FloatingPortal,
  offset,
  type Placement,
  shift,
  size,
  useFloating,
} from '@floating-ui/react'
import { AnimatePresence, motion } from 'motion/react'
import { useLayoutEffect, useRef } from 'react'
import { useContextMenu, useInkwell } from '../context'
import { Ripple } from '../Ripple'
import s from './ContextMenu.module.css'
import { MENU_ATTR } from './extension'
import { SlidingHighlight } from './SlidingHighlight'

const origin = (p: Placement) => {
  const [side, align] = p.split('-') as [string, string | undefined]
  const x = side === 'left' ? 'right' : side === 'right' ? 'left' : align === 'end' ? 'right' : 'left'
  const y = side === 'top' ? 'bottom' : side === 'bottom' ? 'top' : align === 'end' ? 'bottom' : 'top'
  return `${y} ${x}`
}

interface PanelProps {
  seq: number
  level: number
  /** 第 0 层锚定鼠标位置，子菜单锚定父项 */
  anchor: { x: number; y: number } | HTMLElement
}

function Panel({ seq, level, anchor }: PanelProps) {
  const live = useContextMenu()
  // 关闭后退场动画期间 store 已清空，沿用最后一次打开时的状态
  const frozen = useRef(live)
  if (live.open && live.seq === seq) frozen.current = live
  const menu = frozen.current
  const { motion: m } = useInkwell()
  const items = menu.list(level)
  const active = menu.trail[level] ?? -1
  const itemEls = useRef<(HTMLElement | null)[]>([])
  const menuRef = useRef<HTMLDivElement | null>(null)
  const sub = menu.trail.length > level + 1 ? items[active] : undefined

  const { refs, floatingStyles, placement } = useFloating({
    open: true,
    placement: level === 0 ? 'bottom-start' : 'right-start',
    strategy: 'fixed',
    transform: false,
    middleware: [
      offset(level === 0 ? 2 : { mainAxis: 4, alignmentAxis: -6 }),
      flip({ padding: 8, fallbackPlacements: level === 0 ? undefined : ['left-start', 'right-end', 'left-end'] }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ availableHeight, elements }) {
          elements.floating.style.maxHeight = `${Math.min(420, availableHeight)}px`
        },
      }),
    ],
    whileElementsMounted: autoUpdate,
  })

  useLayoutEffect(() => {
    if (anchor instanceof HTMLElement) refs.setReference(anchor)
    else {
      const r = new DOMRect(anchor.x, anchor.y, 0, 0)
      refs.setPositionReference({ getBoundingClientRect: () => r })
    }
  }, [anchor, refs])

  useLayoutEffect(() => {
    if (menu.level === level && active >= 0) itemEls.current[active]?.scrollIntoView({ block: 'nearest' })
  }, [active, level, menu.level])

  const spring = m.enabled ? { type: 'spring' as const, ...m.spring } : { duration: 0 }
  const quick = m.enabled ? { duration: 0.1 * m.timeScale } : { duration: 0 }

  return (
    <>
      <motion.div
        ref={(el) => {
          refs.setFloating(el)
          menuRef.current = el
        }}
        className={s.menu}
        style={{ ...floatingStyles, transformOrigin: origin(placement) }}
        role="menu"
        aria-label={level === 0 ? '右键菜单' : undefined}
        {...{ [MENU_ATTR]: '' }}
        initial={{ opacity: 0, scale: level === 0 ? 0.92 : 0.96, x: level === 0 ? 0 : -6 }}
        animate={{ opacity: 1, scale: 1, x: 0 }}
        exit={{ opacity: 0, scale: 0.97, transition: quick }}
        transition={spring}
        onMouseDown={(e) => e.preventDefault()}
        onContextMenu={(e) => e.preventDefault()}
      >
        <SlidingHighlight
          container={menuRef}
          index={active >= 0 && !items[active]?.disabled ? active : null}
          className={s.highlight}
          tone={items[active]?.item.danger ? 'danger' : undefined}
        />
        {items.map((r, i) => (
          <div key={r.item.id} role="none">
            {r.separated && <div className={s.sep} role="separator" />}
            <motion.div
              ref={(el) => {
                itemEls.current[i] = el
              }}
              role={r.checked ? 'menuitemcheckbox' : 'menuitem'}
              aria-checked={r.item.checked ? r.checked : undefined}
              aria-disabled={r.disabled || undefined}
              aria-haspopup={r.children ? 'menu' : undefined}
              aria-expanded={r.children ? sub === r : undefined}
              data-index={i}
              data-active={i === active || undefined}
              data-danger={r.item.danger || undefined}
              className={s.item}
              onMouseMove={(e) => {
                // 菜单出现在静止的鼠标下方时，浏览器会补发 movement 为 0 的 mousemove，忽略它
                if ((e.movementX || e.movementY) && (i !== active || menu.level !== level)) menu.hover(level, i)
              }}
              onClick={() => menu.activate(level, i)}
              initial={{ opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...spring, delay: m.enabled ? Math.min(i, 12) * 0.014 * m.timeScale : 0 }}
            >
              {!r.disabled && <Ripple />}
              <span className={s.icon}>{r.item.icon}</span>
              <span className={s.title}>{r.item.title}</span>
              <span className={s.trail}>
                {r.checked && (
                  <motion.svg
                    className={s.check}
                    viewBox="0 0 16 16"
                    aria-hidden
                    initial={{ scale: 0.4, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={spring}
                  >
                    <motion.path
                      d="M3.5 8.5l3 3 6-7"
                      initial={{ pathLength: m.enabled ? 0 : 1 }}
                      animate={{ pathLength: 1 }}
                      transition={m.enabled ? { duration: 0.28 * m.timeScale, delay: 0.06 * m.timeScale } : { duration: 0 }}
                    />
                  </motion.svg>
                )}
                {r.item.shortcut && <kbd className={s.kbd}>{r.item.shortcut}</kbd>}
                {r.children && <span className={s.chevron}>›</span>}
              </span>
            </motion.div>
          </div>
        ))}
      </motion.div>
      <AnimatePresence>
        {sub?.children && itemEls.current[active] && (
          <Panel key={sub.item.id} seq={seq} level={level + 1} anchor={itemEls.current[active]!} />
        )}
      </AnimatePresence>
    </>
  )
}

/** 默认右键菜单；可通过 <Inkwell.Root components={{ ContextMenu }}> 替换，菜单项通过 contextMenu prop 定制 */
export function ContextMenu() {
  const { open, seq, x, y } = useContextMenu()
  const { root } = useInkwell()
  return (
    <FloatingPortal root={root}>
      <AnimatePresence>{open && <Panel key={seq} seq={seq} level={0} anchor={{ x, y }} />}</AnimatePresence>
    </FloatingPortal>
  )
}
