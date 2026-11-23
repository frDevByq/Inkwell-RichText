import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { animate, motion, useMotionValue } from 'motion/react'
import { type DragEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react'
import { timeAgo } from '../collab/hooks'
import { useInkwell } from '../context'
import { resolveMenuItems } from '../menu/store'
import s from './BlockHandle.module.css'

interface Target {
  pos: number
  node: PMNode
  dom: HTMLElement
}

const GUTTER = 72

/** 光标所在位置的顶层块 */
function blockAt(editor: Editor, y: number): Target | null {
  const view = editor.view
  let hit: Target | null = null
  view.state.doc.forEach((node, pos) => {
    if (hit) return
    const dom = view.nodeDOM(pos)
    if (!(dom instanceof HTMLElement)) return
    const r = dom.getBoundingClientRect()
    // 块之间的外边距也算在下一个块上，避免手柄在缝隙里闪烁
    if (y < r.bottom + 6) hit = { pos, node, dom }
  })
  return hit
}

/** 选区（光标）所在的顶层块；触屏模式下手柄跟随它 */
function blockAtSelection(editor: Editor): Target | null {
  const view = editor.view
  const $head = view.state.selection.$head
  if ($head.depth < 1) return null
  const pos = $head.before(1)
  const dom = view.nodeDOM(pos)
  if (!(dom instanceof HTMLElement)) return null
  const node = view.state.doc.nodeAt(pos)
  return node ? { pos, node, dom } : null
}

/** 手柄与块首行垂直居中 */
function firstLineCenter(dom: HTMLElement): number {
  // 自定义元素里有可编辑区域（Callout 等）：对齐其中第一个文本块的首行
  const inner = dom.classList.contains('ink-el-host') ? dom.querySelector<HTMLElement>('.ink-editable > *') : null
  if (inner) return inner.getBoundingClientRect().top - dom.getBoundingClientRect().top + firstLineCenter(inner)
  const cs = getComputedStyle(dom)
  const lh = parseFloat(cs.lineHeight)
  const pt = parseFloat(cs.paddingTop) || 0
  if (!Number.isFinite(lh) || dom.classList.contains('ink-el-host') || dom.tagName === 'TABLE' || dom.classList.contains('tableWrapper')) {
    return Math.min(16, dom.getBoundingClientRect().height / 2)
  }
  return pt + lh / 2
}

const prevent = (e: ReactPointerEvent) => e.preventDefault()

/**
 * 块拖拽柄：
 * - PC：悬停顶层块时出现在左侧，弹簧跟随；`⋮⋮` 拖动排序（ProseMirror 原生拖放，FLIP 引擎负责位移动画），单击打开块菜单。
 * - 触屏：不依赖 mousemove，跟随选区所在的顶层块显示（编辑器聚焦且可编辑时）；不启用拖拽。
 * `+` 在下方插入段落并唤起斜杠菜单。
 */
export function BlockHandle({ host }: { host: HTMLElement }) {
  const { editor, motion: m, contextMenu, blockMenu, doc, touch } = useInkwell()
  const [target, setTarget] = useState<Target | null>(null)
  const [visible, setVisible] = useState(false)
  const visibleRef = useRef(false)
  visibleRef.current = visible
  const y = useMotionValue(0)
  const placed = useRef(false)
  const targetRef = useRef<Target | null>(null)
  targetRef.current = target
  const dragging = useRef(false)
  const self = useRef<HTMLDivElement | null>(null)

  /** 把手柄移到目标块的首行（弹簧） */
  const place = (t: Target) => {
    const r = host.getBoundingClientRect()
    const top = t.dom.getBoundingClientRect().top - r.top + firstLineCenter(t.dom)
    if (!placed.current || !m.enabled) {
      y.set(top)
      placed.current = true
    } else if (Math.abs(y.get() - top) > 0.5) {
      animate(y, top, { type: 'spring', ...m.spring })
    }
    setTarget((prev) => (prev?.dom === t.dom && prev.pos === t.pos ? prev : t))
    setVisible(true)
  }

  // PC：跟随鼠标
  useEffect(() => {
    if (touch) return
    let frame = 0
    let last: { x: number; y: number } | null = null
    const update = () => {
      frame = 0
      if (!last || dragging.current) return
      // 指针在手柄上：锁定当前目标，不按手柄所在高度重新命中
      const hr = self.current?.getBoundingClientRect()
      if (hr && visibleRef.current && last.x >= hr.left - 4 && last.x <= hr.right + 4 && last.y >= hr.top - 4 && last.y <= hr.bottom + 4) return
      const r = host.getBoundingClientRect()
      const inside = last.x >= r.left - GUTTER && last.x <= r.right && last.y >= r.top && last.y <= r.bottom
      if (!inside || !editor.isEditable || contextMenu.state.open) {
        setVisible(false)
        return
      }
      const t = blockAt(editor, last.y)
      if (!t) {
        setVisible(false)
        return
      }
      place(t)
    }
    const onMove = (e: MouseEvent) => {
      last = { x: e.clientX, y: e.clientY }
      if (!frame) frame = requestAnimationFrame(update)
    }
    // 打字时隐藏，鼠标再动时出现
    const onKey = () => setVisible(false)
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    document.addEventListener('mousemove', onMove)
    window.addEventListener('scroll', onScroll, true)
    editor.view.dom.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousemove', onMove)
      window.removeEventListener('scroll', onScroll, true)
      editor.view.dom.removeEventListener('keydown', onKey)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [editor, host, m, y, contextMenu, touch])

  // 触屏：跟随选区所在的顶层块；聚焦且可编辑时显示
  useEffect(() => {
    if (!touch) return
    let frame = 0
    const update = () => {
      frame = 0
      const t = editor.isEditable && editor.view.hasFocus() && !contextMenu.state.open ? blockAtSelection(editor) : null
      if (t) place(t)
      else setVisible(false)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    const onBlur = () => setVisible(false)
    document.addEventListener('selectionchange', schedule)
    window.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    editor.on('transaction', schedule)
    editor.on('focus', schedule)
    editor.on('blur', onBlur)
    schedule()
    return () => {
      document.removeEventListener('selectionchange', schedule)
      window.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
      editor.off('transaction', schedule)
      editor.off('focus', schedule)
      editor.off('blur', onBlur)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [editor, host, m, y, contextMenu, touch])

  // PC：文档变化后块的位置会动（FLIP），手柄先藏起来，等鼠标再动
  useEffect(() => {
    if (touch) return
    const hide = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged && !dragging.current) setVisible(false)
    }
    editor.on('transaction', hide)
    return () => {
      editor.off('transaction', hide)
    }
  }, [editor, touch])

  /** 重新确认目标仍在文档中，返回最新位置 */
  const resolve = (): Target | null => {
    const t = targetRef.current
    if (!t) return null
    const view = editor.view
    if (t.pos < view.state.doc.content.size && view.nodeDOM(t.pos) === t.dom) {
      return { ...t, node: view.state.doc.nodeAt(t.pos)! }
    }
    return null
  }

  const onAdd = (e: ReactMouseEvent) => {
    const t = resolve()
    if (!t) return
    const view = editor.view
    const above = e.altKey
    const at = above ? t.pos : t.pos + t.node.nodeSize
    const para = editor.schema.nodes.paragraph!.create()
    // 当前块是空段落：直接在里面唤起斜杠菜单
    const reuse = !above && t.node.type.name === 'paragraph' && t.node.content.size === 0
    let tr = view.state.tr
    let cursor = t.pos + 1
    if (!reuse) {
      tr = tr.insert(at, para)
      cursor = at + 1
    }
    tr = tr.setSelection(TextSelection.create(tr.doc, cursor))
    view.dispatch(tr.scrollIntoView())
    view.focus()
    // 亲手输入的 `/` 才会唤起菜单：这里模拟一次输入
    view.dispatch(view.state.tr.insertText('/'))
  }

  const onDragStart = (e: DragEvent) => {
    const t = resolve()
    if (!t || !e.dataTransfer) return
    const view = editor.view
    const sel = NodeSelection.create(view.state.doc, t.pos)
    view.dispatch(view.state.tr.setSelection(sel))
    const slice = sel.content()
    const { dom, text } = view.serializeForClipboard(slice)
    e.dataTransfer.clearData()
    e.dataTransfer.setData('text/html', dom.innerHTML)
    e.dataTransfer.setData('text/plain', text)
    e.dataTransfer.effectAllowed = 'copyMove'
    e.dataTransfer.setDragImage(t.dom, 0, 0)
    // node：放下时据此删除原块（PM 内部 Dragging 结构，类型声明里没有这个字段）
    view.dragging = { slice, move: true, node: sel } as typeof view.dragging
    dragging.current = true
  }

  const onDragEnd = () => {
    dragging.current = false
    setVisible(false)
  }

  const onMenu = (e: ReactMouseEvent<HTMLButtonElement>) => {
    const t = resolve()
    const fn = blockMenu()
    if (!t || !fn) return
    const view = editor.view
    view.focus()
    // 文本块：光标放进块里，「转换为」等命令作用于它；其余：选中整个节点
    const sel = t.node.isTextblock
      ? TextSelection.create(view.state.doc, t.pos + 1 + t.node.content.size)
      : NodeSelection.create(view.state.doc, t.pos)
    view.dispatch(view.state.tr.setSelection(sel))
    const ctx = { editor, pos: t.pos, empty: true, target: t.dom, event: e.nativeEvent }
    const items = resolveMenuItems(fn(ctx), ctx)
    if (!items.length) return
    const r = e.currentTarget.getBoundingClientRect()
    contextMenu.show({ x: r.left, y: r.bottom + 4, items, ctx, keyboard: e.detail === 0 })
  }

  const spring = m.enabled ? { type: 'spring' as const, ...m.spring } : { duration: 0 }

  // 协作模式：悬停拖拽柄显示块的最后修改者
  const meta = doc && target?.node.attrs.id ? doc.blockMeta(target.node.attrs.id as string) : null
  const by = meta && doc?.getUser(meta.updatedBy)
  const author = meta ? `${by?.name ?? '未知'}${by?.kind === 'agent' ? '（Agent）' : ''} · ${timeAgo(meta.updatedAt)}\n` : ''

  return (
    <motion.div
      ref={self}
      className={s.handle}
      style={{ y }}
      initial={false}
      animate={{ opacity: visible ? 1 : 0, scale: visible ? 1 : 0.9 }}
      transition={spring}
      data-visible={visible || undefined}
      contentEditable={false}
      aria-hidden={!visible}
      // 触屏：点手柄不能让编辑器失焦，否则手柄会立刻隐藏
      onPointerDown={touch ? prevent : undefined}
    >
      <button type="button" className={s.btn} aria-label="在下方插入（⌥ 点击插入到上方）" title="插入块" onClick={onAdd}>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
      <button
        type="button"
        className={s.btn}
        data-grip=""
        draggable={!touch}
        aria-label={touch ? '块菜单' : '拖动排序，单击打开块菜单'}
        title={`${author}${touch ? '块菜单' : '拖动排序 / 块菜单'}`}
        onDragStart={touch ? undefined : onDragStart}
        onDragEnd={touch ? undefined : onDragEnd}
        onClick={onMenu}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden>
          {[7, 12, 17].flatMap((cy) => [9, 15].map((cx) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.5" />))}
        </svg>
      </button>
    </motion.div>
  )
}
