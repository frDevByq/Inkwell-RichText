import {
  autoUpdate,
  flip,
  FloatingFocusManager,
  FloatingPortal,
  offset,
  type Placement,
  shift,
  size,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useListNavigation,
  useRole,
} from '@floating-ui/react'
import { AnimatePresence, motion } from 'motion/react'
import { type ReactNode, useMemo, useRef, useState } from 'react'
import { useInkwell } from '../context'
import { SlidingHighlight } from '../menu/SlidingHighlight'
import { Ripple } from '../Ripple'
import s from './Dropdown.module.css'

export interface DropdownItem {
  id: string
  label: string
  icon?: ReactNode
  checked?: boolean
  danger?: boolean
  /** 前面加分隔线 */
  separated?: boolean
}

interface DropdownProps {
  items: DropdownItem[]
  onSelect: (id: string) => void
  /** 触发按钮内容 */
  trigger: ReactNode
  triggerClassName?: string
  /** 触发按钮的 aria-label / title */
  label: string
  placement?: Placement
  /** 传入则显示搜索框 */
  searchPlaceholder?: string
}

const origin = (p: Placement) => `${p.startsWith('top') ? 'bottom' : 'top'} ${p.endsWith('end') ? 'right' : 'left'}`

/** 代码块头部用的下拉菜单：视觉与右键菜单一致（单一高亮块弹簧滑动、勾选描绘） */
export function Dropdown({ items, onSelect, trigger, triggerClassName, label, placement = 'bottom-end', searchPlaceholder }: DropdownProps) {
  const { root, motion: m } = useInkwell()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const listRef = useRef<(HTMLElement | null)[]>([])
  const inputRef = useRef<HTMLInputElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? items.filter((it) => it.label.toLowerCase().includes(q) || it.id.toLowerCase().includes(q)) : items
  }, [items, query])
  const selected = shown.findIndex((it) => it.checked)

  const { refs, floatingStyles, context, placement: p } = useFloating({
    open,
    onOpenChange: (o) => {
      setOpen(o)
      if (!o) setQuery('')
    },
    placement,
    strategy: 'fixed',
    transform: false,
    middleware: [
      offset(6),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ availableHeight, elements }) {
          elements.floating.style.maxHeight = `${Math.min(340, availableHeight)}px`
        },
      }),
    ],
    whileElementsMounted: autoUpdate,
  })

  const { getReferenceProps, getFloatingProps, getItemProps } = useInteractions([
    useClick(context),
    useDismiss(context),
    useRole(context, { role: 'listbox' }),
    useListNavigation(context, {
      listRef,
      activeIndex: active,
      selectedIndex: selected >= 0 ? selected : null,
      onNavigate: setActive,
      virtual: !!searchPlaceholder,
      loop: true,
    }),
  ])

  const choose = (i: number) => {
    const it = shown[i]
    if (!it) return
    onSelect(it.id)
    setOpen(false)
    setQuery('')
  }

  const spring = m.enabled ? { type: 'spring' as const, ...m.spring } : { duration: 0 }
  const quick = m.enabled ? { duration: 0.1 * m.timeScale } : { duration: 0 }

  return (
    <>
      <button
        ref={refs.setReference}
        type="button"
        className={triggerClassName}
        aria-label={label}
        title={label}
        data-open={open || undefined}
        {...getReferenceProps({ onMouseDown: (e) => e.preventDefault() })}
      >
        {trigger}
      </button>
      <FloatingPortal root={root}>
        <AnimatePresence>
          {open && (
            <FloatingFocusManager context={context} modal={false} initialFocus={searchPlaceholder ? inputRef : -1}>
              <motion.div
                ref={refs.setFloating}
                className={s.menu}
                style={{ ...floatingStyles, transformOrigin: origin(p) }}
                initial={{ opacity: 0, scale: 0.94, y: p.startsWith('top') ? 4 : -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, transition: quick }}
                transition={spring}
                {...getFloatingProps({
                  onKeyDown(e) {
                    const typing = e.target instanceof HTMLInputElement
                    if ((e.key === 'Enter' || (e.key === ' ' && !typing)) && active != null) {
                      e.preventDefault()
                      choose(active)
                    }
                  },
                })}
              >
                {searchPlaceholder && (
                  <input
                    ref={inputRef}
                    className={s.search}
                    placeholder={searchPlaceholder}
                    value={query}
                    aria-autocomplete="list"
                    onChange={(e) => {
                      setQuery(e.target.value)
                      setActive(0)
                    }}
                  />
                )}
                <div ref={scrollRef} className={s.list}>
                  <SlidingHighlight
                    container={scrollRef}
                    index={active}
                    className={s.highlight}
                    tone={active != null && shown[active]?.danger ? 'danger' : undefined}
                  />
                  {shown.length === 0 && <div className={s.empty}>无匹配项</div>}
                  {shown.map((it, i) => (
                    <div key={it.id} role="none">
                      {it.separated && i > 0 && <div className={s.sep} role="separator" />}
                      <div
                        ref={(el) => {
                          listRef.current[i] = el
                        }}
                        role="option"
                        tabIndex={i === active ? 0 : -1}
                        aria-selected={i === active}
                        aria-checked={it.checked}
                        data-index={i}
                        data-active={i === active || undefined}
                        data-danger={it.danger || undefined}
                        className={s.item}
                        {...getItemProps({ onClick: () => choose(i) })}
                      >
                        <Ripple />
                        {it.icon && <span className={s.icon}>{it.icon}</span>}
                        <span className={s.label}>{it.label}</span>
                        {it.checked && (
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
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            </FloatingFocusManager>
          )}
        </AnimatePresence>
      </FloatingPortal>
    </>
  )
}
