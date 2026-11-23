import { TextSelection } from '@tiptap/pm/state'
import type { Editor } from '@tiptap/core'
import { AnimatePresence, motion, useMotionValue, useSpring, useTransform } from 'motion/react'
import { type ReactNode, useEffect, useReducer, useState } from 'react'
import { useInkwell } from '../context'
import { occludedHeight } from '../input'
import s from './KeyboardBar.module.css'

const prevent = (e: { preventDefault(): void }) => e.preventDefault()

const icon = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
)

/** 当前编辑器是否持有焦点（随 focus / blur 更新） */
function useFocused(editor: Editor): boolean {
  const [focused, setFocused] = useState(() => editor.isFocused)
  useEffect(() => {
    const on = () => setFocused(editor.isFocused)
    editor.on('focus', on)
    editor.on('blur', on)
    on()
    return () => {
      editor.off('focus', on)
      editor.off('blur', on)
    }
  }, [editor])
  return focused
}

/** 软键盘遮挡高度（px），随 visualViewport 变化 */
function useOccluded(): number {
  const [px, setPx] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () => setPx(occludedHeight(window.innerHeight, { height: vv.height, offsetTop: vv.offsetTop }))
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [])
  return px
}

/** 在光标处唤起斜杠菜单：斜杠只认行首亲手输入的 `/`，所以光标不在空段落时先在下方插入一个空段落 */
function insertSlash(editor: Editor) {
  const view = editor.view
  view.focus()
  const { $from } = view.state.selection
  const emptyBlock = $from.parent.isTextblock && $from.parent.content.size === 0
  if (!emptyBlock && $from.depth >= 1) {
    const at = $from.after(1)
    const tr = view.state.tr.insert(at, editor.schema.nodes.paragraph!.create())
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView())
  }
  view.dispatch(view.state.tr.insertText('/'))
}

/** 撤销 / 重做：协作模式下由 Yjs UndoManager 接管，命令名可能不存在，用 editor.can() 判断 */
function historyAvailable(editor: Editor, name: 'undo' | 'redo'): boolean {
  if (!editor.isEditable || !(name in editor.commands)) return false
  return name === 'undo' ? editor.can().undo() : editor.can().redo()
}

interface ButtonProps {
  label: string
  active?: boolean
  disabled?: boolean
  onRun: () => void
  children: ReactNode
}

function Btn({ label, active, disabled, onRun, children }: ButtonProps) {
  return (
    <button
      type="button"
      className={s.btn}
      aria-label={label}
      title={label}
      aria-pressed={active === undefined ? undefined : active}
      data-active={active || undefined}
      disabled={disabled}
      // 不抢焦点：点按钮时键盘保持弹出（收起键盘按钮除外，它本来就要失焦）
      onPointerDown={prevent}
      onMouseDown={prevent}
      onClick={onRun}
    >
      {children}
    </button>
  )
}

function Bar() {
  const { editor, motion: m } = useInkwell()
  const occluded = useOccluded()
  // 按钮的勾选 / 禁用态随事务更新
  const [, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    editor.on('transaction', bump)
    return () => {
      editor.off('transaction', bump)
    }
  }, [editor])

  // 贴在软键盘上方：bottom = max(--ink-keyboard-inset, 键盘遮挡高度)，遮挡高度用弹簧跟随
  const raw = useMotionValue(occluded)
  const smooth = useSpring(raw, m.spring)
  useEffect(() => {
    raw.set(occluded)
  }, [occluded, raw])
  const v = m.enabled ? smooth : raw
  const bottom = useTransform(v, (px) => `max(var(--ink-keyboard-inset, 0px), ${Math.round(px)}px)`)

  const spring = m.enabled ? { type: 'spring' as const, ...m.spring } : { duration: 0 }
  const chain = () => editor.chain().focus()
  const editable = editor.isEditable

  return (
    <motion.div
      className={s.bar}
      role="toolbar"
      aria-label="编辑工具"
      data-ink-keyboard-bar=""
      style={{ bottom }}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8, transition: m.enabled ? { duration: 0.12 * m.timeScale } : { duration: 0 } }}
      transition={spring}
    >
      <Btn label="插入块（/）" disabled={!editable} onRun={() => insertSlash(editor)}>
        {icon(<path d="M12 5v14M5 12h14" />)}
      </Btn>
      <Btn label="标题" active={editor.isActive('heading', { level: 2 })} disabled={!editable} onRun={() => chain().toggleHeading({ level: 2 }).run()}>
        {icon(<path d="M4 6v12M12 6v12M4 12h8M17 10l3-2v8" />)}
      </Btn>
      <Btn label="无序列表" active={editor.isActive('bulletList')} disabled={!editable} onRun={() => chain().toggleBulletList().run()}>
        {icon(<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />)}
      </Btn>
      <Btn label="待办" active={editor.isActive('taskList')} disabled={!editable || !editor.can().toggleTaskList()} onRun={() => chain().toggleTaskList().run()}>
        {icon(
          <>
            <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
            <path d="m8.5 12 2.5 2.5 4.5-5" />
          </>,
        )}
      </Btn>
      <Btn label="撤销" disabled={!historyAvailable(editor, 'undo')} onRun={() => chain().undo().run()}>
        {icon(<path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />)}
      </Btn>
      <Btn label="重做" disabled={!historyAvailable(editor, 'redo')} onRun={() => chain().redo().run()}>
        {icon(<path d="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />)}
      </Btn>
      <Btn label="收起键盘" onRun={() => editor.view.dom.blur()}>
        {icon(<path d="M6 9l6 6 6-6M4 19h16" />)}
      </Btn>
    </motion.div>
  )
}

/**
 * 键盘上方工具栏（仅触屏模式、编辑器聚焦时显示）：插入块、标题、列表、待办、撤销、重做、收起键盘。
 * 放在 Root 内任意位置；布局上它是 position: fixed，贴在软键盘上方。
 */
export function KeyboardBar() {
  const { editor, touch } = useInkwell()
  const focused = useFocused(editor)
  return (
    <AnimatePresence>
      {touch && focused && <Bar key="keyboard-bar" />}
    </AnimatePresence>
  )
}
