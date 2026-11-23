import { FloatingPortal, autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/react'
import { TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { AnimatePresence, animate, motion, useMotionValue } from 'motion/react'
import { Fragment, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { useContextMenu, useInkwell } from '../context'
import { type Box, boundsOf, shouldShowSelectionMenu } from './selection'
import s from './SelectionMenu.module.css'
import { type ContextMenuContext, type ResolvedMenuItem, resolveMenuItems } from './store'

/** 当前选区两端的包围盒；多行选区取并集。编辑器未挂载时返回 null */
function selectionBox(view: EditorView): Box | null {
  const { from, to } = view.state.selection
  try {
    return boundsOf(view.coordsAtPos(from), view.coordsAtPos(to))
  } catch {
    return null
  }
}

const prevent = (e: { preventDefault(): void }) => e.preventDefault()

interface BarProps {
  ctx: ContextMenuContext
  items: ResolvedMenuItem[]
  touch: boolean
  measure: () => Box | null
}

/** 浮动条本体：@floating-ui 虚拟元素定位，位置变化用弹簧跟随 */
function SelectionBar({ ctx, items, touch, measure }: BarProps) {
  const { motion: m } = useInkwell()
  const measureRef = useRef(measure)
  measureRef.current = measure

  const { refs, x, y, placement, isPositioned, update } = useFloating({
    open: true,
    // 触屏放在选区下方，避开 Android 系统选区工具栏（它在上方）；桌面放在上方
    placement: touch ? 'bottom' : 'top',
    strategy: 'fixed',
    transform: false,
    middleware: [
      // 触屏下方有系统选区手柄（约 24px），让开它
      offset(touch ? 28 : 8),
      flip({ padding: 8, fallbackPlacements: [touch ? 'top' : 'bottom'] }),
      shift({ padding: 8 }),
    ],
    whileElementsMounted: autoUpdate,
  })

  // 虚拟元素只设置一次；每次渲染重新测量选区（滚动、输入、勾选态变化都会走到这里）
  useLayoutEffect(() => {
    refs.setPositionReference({
      // contextElement 让 autoUpdate 监听编辑器所在的滚动容器，滚动时重新定位
      contextElement: ctx.editor.view.dom,
      getBoundingClientRect: () => {
        const b = measureRef.current()
        return b ? new DOMRect(b.left, b.top, b.right - b.left, b.bottom - b.top) : new DOMRect()
      },
    })
  }, [refs, ctx.editor])
  useLayoutEffect(() => {
    update()
  })

  const mx = useMotionValue(0)
  const my = useMotionValue(0)
  const placed = useRef(false)
  useLayoutEffect(() => {
    if (!isPositioned) return
    if (!placed.current || !m.enabled) {
      mx.set(x)
      my.set(y)
      placed.current = true
      return
    }
    animate(mx, x, { type: 'spring', ...m.spring })
    animate(my, y, { type: 'spring', ...m.spring })
  }, [x, y, isPositioned, m, mx, my])

  const spring = m.enabled ? { type: 'spring' as const, ...m.spring } : { duration: 0 }
  const quick = m.enabled ? { duration: 0.12 * m.timeScale } : { duration: 0 }
  const origin = placement.startsWith('top') ? 'bottom center' : 'top center'

  const run = (r: ResolvedMenuItem) => {
    if (r.disabled || r.children) return
    void r.item.run?.(ctx)
  }

  return (
    <motion.div
      ref={refs.setFloating}
      className={s.bar}
      role="toolbar"
      aria-label="文本格式"
      data-touch={touch || undefined}
      data-ink-selection-menu=""
      style={{ position: 'fixed', left: 0, top: 0, x: mx, y: my, transformOrigin: origin }}
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96, transition: quick }}
      transition={spring}
      // 按钮不抢焦点、不丢选区
      onMouseDown={prevent}
      onPointerDown={prevent}
    >
      {items.map((r, i) => {
        const label = typeof r.item.title === 'string' ? (r.item.shortcut ? `${r.item.title}（${r.item.shortcut}）` : r.item.title) : undefined
        return (
          <Fragment key={r.item.id}>
            {r.separated && i > 0 && <span className={s.sep} role="separator" />}
            <button
              type="button"
              className={s.btn}
              aria-label={label}
              title={label}
              aria-pressed={r.item.checked ? r.checked : undefined}
              data-active={r.checked || undefined}
              disabled={r.disabled}
              onClick={() => run(r)}
            >
              {r.item.icon}
            </button>
          </Fragment>
        )
      })}
    </motion.div>
  )
}

/**
 * 选区浮动菜单（PC 与触屏都有）：文字选区非空、编辑器聚焦时，在选区附近显示一排图标按钮。
 * 显示条件见 shouldShowSelectionMenu。可通过 Root 的 selectionMenu 增删项，
 * 或 components={{ SelectionMenu: null }} 关闭渲染。
 */
export function SelectionMenu() {
  const { editor, touch, root, selectionMenu } = useInkwell()
  const cm = useContextMenu()
  const [, bump] = useReducer((n: number) => n + 1, 0)
  // 触屏：选区稳定后才显示；桌面：松开鼠标后才显示
  const [settled, setSettled] = useState(true)
  const dragging = useRef(false)

  useEffect(() => {
    const update = () => bump()
    editor.on('transaction', update)
    editor.on('focus', update)
    editor.on('blur', update)
    return () => {
      editor.off('transaction', update)
      editor.off('focus', update)
      editor.off('blur', update)
    }
  }, [editor])

  useEffect(() => {
    let timer = 0
    const onSelection = () => {
      bump()
      if (!touch) return
      setSettled(false)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setSettled(true), 300)
    }
    const onScroll = () => bump()
    document.addEventListener('selectionchange', onSelection)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('selectionchange', onSelection)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [touch])

  useEffect(() => {
    if (touch) return
    const down = (e: PointerEvent) => {
      if (editor.view.dom.contains(e.target as Node)) {
        dragging.current = true
        bump()
      }
    }
    const up = () => {
      if (!dragging.current) return
      dragging.current = false
      bump()
    }
    document.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    return () => {
      document.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
    }
  }, [editor, touch])

  if (editor.isDestroyed) return null
  const getItems = selectionMenu()
  if (!getItems) return null

  const { view, state } = editor
  const sel = state.selection
  const ctx: ContextMenuContext = {
    editor,
    pos: sel.head,
    empty: false,
    target: view.dom,
    // 选区菜单不是由鼠标事件打开的；宿主项里不要依赖 ctx.event
    event: undefined as unknown as MouseEvent,
  }
  const items = resolveMenuItems(getItems(ctx), ctx)
  const visible = shouldShowSelectionMenu({
    enabled: true,
    focused: view.hasFocus(),
    textSelection: sel instanceof TextSelection && !sel.empty,
    inCode: !!(sel.$from.parent.type.spec.code || sel.$to.parent.type.spec.code),
    composing: view.composing,
    contextMenuOpen: cm.open,
    settled: touch ? settled : !dragging.current,
    hasItems: items.length > 0,
  })

  return (
    <FloatingPortal root={root}>
      <AnimatePresence>
        {visible && (
          <SelectionBar
            key="selection-menu"
            ctx={ctx}
            items={items}
            touch={touch}
            measure={() => selectionBox(editor.view)}
          />
        )}
      </AnimatePresence>
    </FloatingPortal>
  )
}
