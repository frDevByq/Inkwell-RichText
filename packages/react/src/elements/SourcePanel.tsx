import type { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { AnimatePresence, motion } from 'motion/react'
import { useLayoutEffect, useRef } from 'react'
import { useInkwell } from '../context'
import s from './elements.module.css'

interface SourcePanelProps {
  open: boolean
  value: string
  onChange: (v: string) => void
  /** Esc / Mod-Enter 时调用：通常把光标移到节点之后 */
  onDone: () => void
  placeholder?: string
  label: string
  /** 错误提示 */
  error?: string | null
  mono?: boolean
  autoFocus?: boolean
}

/** 原子块的源码编辑面板（公式、Mermaid）：高度随内容增长，开合走弹簧 */
export function SourcePanel({ open, value, onChange, onDone, placeholder, label, error, mono = true, autoFocus }: SourcePanelProps) {
  const { motion: m } = useInkwell()
  const ref = useRef<HTMLTextAreaElement | null>(null)
  const spring = m.enabled ? { type: 'spring' as const, ...m.spring } : { duration: 0 }

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${el.scrollHeight}px`
  }, [value, open])

  useLayoutEffect(() => {
    if (open && autoFocus) ref.current?.focus({ preventScroll: true })
  }, [open, autoFocus])

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          className={s.source}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={spring}
        >
          <div className={s.sourceInner}>
            <textarea
              ref={ref}
              className={s.textarea}
              data-mono={mono || undefined}
              value={value}
              rows={1}
              spellCheck={false}
              aria-label={label}
              placeholder={placeholder}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
                  e.preventDefault()
                  onDone()
                }
              }}
            />
            <AnimatePresence initial={false}>
              {error && (
                <motion.div
                  className={s.error}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={spring}
                >
                  {error}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** 把光标放到节点之后并聚焦编辑器 */
export function exitNode(editor: Editor, getPos: () => number | undefined) {
  const pos = getPos()
  if (pos == null) return
  const node = editor.state.doc.nodeAt(pos)
  if (!node) return
  const after = pos + node.nodeSize
  const { state } = editor
  const sel = after <= state.doc.content.size ? TextSelection.near(state.doc.resolve(after)) : TextSelection.atEnd(state.doc)
  editor.view.dispatch(state.tr.setSelection(sel).scrollIntoView())
  editor.view.focus()
}

/** 选中节点（点击渲染结果进入编辑） */
export function selectNode(editor: Editor, getPos: () => number | undefined) {
  const pos = getPos()
  if (pos == null) return
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)))
}
