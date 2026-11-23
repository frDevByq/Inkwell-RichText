import {
  foldRanges,
  getCodeFolds,
  hiddenLines,
  type InkCodeBlockAttrs,
  setCodeFolds,
  springEasing,
  toggleCodeFold,
} from '@inkwell/core'
import type { Editor } from '@tiptap/core'
import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { AnimatePresence, motion } from 'motion/react'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useInkwell } from '../context'
import { Pressable } from '../Ripple'
import s from './CodeBlock.module.css'
import { Dropdown, type DropdownItem } from './Dropdown'
import { canonicalLanguage, defaultCodeThemes, languagesFrom, themeStyle } from './options'

const icon = (children: ReactNode, size = 15) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    {children}
  </svg>
)

const icons = {
  chevron: icon(<path d="m9 6 6 6-6 6" />, 14),
  down: icon(<path d="m6 9 6 6 6-6" />, 13),
  copy: icon(
    <>
      <rect x="8.5" y="8.5" width="12" height="12" rx="2.5" />
      <path d="M15.5 8.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5" />
    </>,
  ),
  check: icon(<path d="m5 12.5 4.5 4.5L19 7.5" />),
  run: icon(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 8.8v6.4l5.2-3.2z" fill="currentColor" stroke="none" />
    </>,
  ),
  more: icon(
    <>
      <circle cx="5" cy="12" r="1.2" fill="currentColor" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
      <circle cx="19" cy="12" r="1.2" fill="currentColor" />
    </>,
  ),
  lines: icon(<path d="M4 6h1M4 12h1M4 18h1M9 6h11M9 12h11M9 18h11" />),
  fold: icon(<path d="m7 15 5-5 5 5M7 20h10M7 4h10" />),
  unfold: icon(<path d="m7 9 5 5 5-5M7 20h10M7 4h10" />),
  trash: icon(<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />),
}

/** 订阅编辑器事务，取一个可比较的快照 */
function useEditorSnapshot<T extends string | boolean>(editor: Editor, get: () => T): T {
  const sub = useCallback(
    (cb: () => void) => {
      editor.on('transaction', cb)
      editor.on('update', cb)
      return () => {
        editor.off('transaction', cb)
        editor.off('update', cb)
      }
    },
    [editor],
  )
  return useSyncExternalStore(sub, get, get)
}

/** 代码块 NodeView：头部栏（折叠、标题、语言、主题、复制、运行、更多）+ 行号槽 + 行折叠；editable=false 时切到只读头部 */
export function CodeBlockView({ node, editor, getPos, updateAttributes, deleteNode, extension }: ReactNodeViewProps) {
  const { motion: m, codeBlock: opts } = useInkwell()
  const attrs = node.attrs as InkCodeBlockAttrs
  const editable = useEditorSnapshot(editor, () => editor.isEditable)
  const text = node.textContent
  const lines = useMemo(() => text.split('\n'), [text])
  const ranges = useMemo(() => foldRanges(text), [text])
  const foldKey = useEditorSnapshot(editor, () => {
    const pos = getPos()
    return pos == null ? '' : getCodeFolds(editor.state, pos).join(',')
  })
  const folded = useMemo(() => new Set(foldKey ? foldKey.split(',').map(Number) : []), [foldKey])
  const hidden = useMemo(() => hiddenLines(ranges, folded), [ranges, folded])

  const [collapsed, setCollapsed] = useState(false)
  const [copied, setCopied] = useState(false)
  const [running, setRunning] = useState(false)

  const themes = useMemo(() => (opts.themes ? opts.themes(defaultCodeThemes) : defaultCodeThemes), [opts.themes])
  const theme =
    themes.find((t) => t.id === (attrs.theme ?? opts.defaultTheme ?? 'inkwell')) ?? themes[0] ?? defaultCodeThemes[0]!

  const languages = useMemo(() => {
    const registered: string[] = extension.options.lowlight?.listLanguages?.() ?? []
    const defaults = languagesFrom(registered)
    return opts.languages ? opts.languages(defaults) : defaults
  }, [extension, opts.languages])
  const lang = canonicalLanguage(attrs.language)
  const langName = languages.find((l) => l.id === lang)?.name ?? attrs.language ?? 'Plain Text'

  const spring = m.enabled ? { type: 'spring' as const, ...m.spring } : { duration: 0 }
  const curve = useMemo(() => springEasing(m.spring), [m.spring])

  // 行折叠：头行之下的内容被 display:none，body 高度用 WAAPI 弹簧过渡（body 是 NodeView 自己的 DOM，不归 PM 管）
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const lastH = useRef(0)
  const lastFold = useRef(foldKey)
  useLayoutEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const h = el.offsetHeight
    if (lastFold.current !== foldKey && m.enabled && lastH.current && h && h !== lastH.current) {
      el.animate([{ height: `${lastH.current}px` }, { height: `${h}px` }], { duration: curve.duration, easing: curve.easing })
    }
    lastFold.current = foldKey
    lastH.current = h
  })

  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1400)
    return () => clearTimeout(t)
  }, [copied])

  const lineStart = (i: number) => {
    let off = 0
    for (let k = 0; k < i; k++) off += lines[k]!.length + 1
    return off
  }
  const toggleLine = (i: number) => {
    const pos = getPos()
    if (pos == null) return
    editor.view.dispatch(toggleCodeFold(editor.state.tr, pos + 1 + lineStart(i)))
  }
  const setFolds = (ls: number[]) => {
    const pos = getPos()
    if (pos != null) editor.view.dispatch(setCodeFolds(editor.state, pos, ls))
  }

  /** 头部按钮不抢编辑器焦点 */
  const keep = { onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault() }

  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => setCopied(true))
  }
  const run = () => {
    if (!opts.onRun || running) return
    const r = opts.onRun({ code: text, language: attrs.language, title: attrs.title, editor })
    if (r && typeof (r as Promise<unknown>).then === 'function') {
      setRunning(true)
      void (r as Promise<unknown>).finally(() => setRunning(false))
    }
  }

  const focusCode = () => {
    const pos = getPos()
    if (pos != null) editor.chain().focus(pos + 1).run()
  }

  const langItems: DropdownItem[] = languages.map((l) => ({ id: l.id, label: l.name, checked: l.id === lang }))
  const themeItems: DropdownItem[] = themes.map((t) => ({ id: t.id, label: t.name, checked: t.id === theme.id }))
  const moreItems: DropdownItem[] = [
    { id: 'lines', label: '显示行号', icon: icons.lines, checked: attrs.lineNumbers },
    { id: 'fold', label: '全部折叠', icon: icons.fold, separated: true },
    { id: 'unfold', label: '全部展开', icon: icons.unfold },
    { id: 'delete', label: '删除代码块', icon: icons.trash, danger: true, separated: true },
  ]
  const onMore = (id: string) => {
    if (id === 'lines') updateAttributes({ lineNumbers: !attrs.lineNumbers })
    else if (id === 'fold') setFolds([...ranges.keys()])
    else if (id === 'unfold') setFolds([])
    else if (id === 'delete') deleteNode()
  }

  const copyIcon = (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={copied ? 'ok' : 'copy'}
        className={s.swap}
        data-ok={copied || undefined}
        initial={{ scale: 0.5, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.5, opacity: 0 }}
        transition={spring}
      >
        {copied ? icons.check : icons.copy}
      </motion.span>
    </AnimatePresence>
  )

  return (
    <NodeViewWrapper
      className={`${s.block} ink-code`}
      style={themeStyle(theme.vars)}
      data-theme={theme.id}
      data-mode={editable ? 'edit' : 'read'}
    >
      <div className={s.header} contentEditable={false}>
        <button
          type="button"
          className={s.collapse}
          aria-label={collapsed ? '展开代码块' : '折叠代码块'}
          aria-expanded={!collapsed}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setCollapsed((c) => !c)}
        >
          <motion.span className={s.chev} initial={false} animate={{ rotate: collapsed ? 0 : 90 }} transition={spring}>
            {icons.chevron}
          </motion.span>
        </button>
        {editable ? (
          <input
            className={s.title}
            value={attrs.title}
            placeholder="添加标题"
            spellCheck={false}
            aria-label="代码块标题"
            onChange={(e) => updateAttributes({ title: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'ArrowDown') {
                e.preventDefault()
                focusCode()
              }
            }}
          />
        ) : (
          <span className={s.titleText}>{attrs.title}</span>
        )}
        <AnimatePresence initial={false}>
          {collapsed && (
            <motion.span
              className={s.count}
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -4 }}
              transition={spring}
            >
              {lines.length} 行
            </motion.span>
          )}
        </AnimatePresence>

        <div className={s.tools}>
          {editable ? (
            <>
              <Dropdown
                label="语言"
                items={langItems}
                onSelect={(id) => updateAttributes({ language: id || null })}
                searchPlaceholder="搜索语言"
                triggerClassName={s.select}
                trigger={
                  <>
                    <span>{langName}</span>
                    {icons.down}
                  </>
                }
              />
              <Dropdown
                label="主题"
                items={themeItems}
                onSelect={(id) => updateAttributes({ theme: id === (opts.defaultTheme ?? 'inkwell') ? null : id })}
                triggerClassName={s.select}
                trigger={
                  <>
                    <span>{theme.name}</span>
                    {icons.down}
                  </>
                }
              />
              <span className={s.sep} />
              <Pressable {...keep} className={s.iconBtn} aria-label="复制代码" title="复制代码" onClick={copy}>
                {copyIcon}
              </Pressable>
              {opts.onRun && (
                <Pressable
                  {...keep}
                  className={s.iconBtn}
                  aria-label="运行代码"
                  title="运行代码"
                  data-running={running || undefined}
                  onClick={run}
                >
                  {icons.run}
                </Pressable>
              )}
              <Dropdown label="更多" items={moreItems} onSelect={onMore} triggerClassName={s.iconBtn} trigger={icons.more} />
            </>
          ) : (
            <>
              <span className={s.langText}>{langName}</span>
              <span className={s.sep} />
              {opts.onRun && (
                <Pressable {...keep} className={s.textBtn} data-running={running || undefined} onClick={run}>
                  {icons.run}
                  <span>运行代码</span>
                </Pressable>
              )}
              <Pressable {...keep} className={s.textBtn} onClick={copy}>
                {copyIcon}
                <span>{copied ? '已复制' : '复制代码'}</span>
              </Pressable>
            </>
          )}
        </div>
      </div>

      <motion.div
        className={s.collapsible}
        initial={false}
        animate={{ height: collapsed ? 0 : 'auto', opacity: collapsed ? 0 : 1 }}
        transition={spring}
      >
        <div ref={bodyRef} className={s.body}>
          <div className={s.gutter} contentEditable={false} data-numbers={attrs.lineNumbers || undefined} aria-hidden>
            {lines.map((_, i) =>
              hidden.has(i) ? null : (
                <div key={i} className={s.ln}>
                  {ranges.has(i) && (
                    <button
                      type="button"
                      tabIndex={-1}
                      className={s.fold}
                      data-folded={folded.has(i) || undefined}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => toggleLine(i)}
                    >
                      <motion.span
                        className={s.chev}
                        initial={false}
                        animate={{ rotate: folded.has(i) ? 0 : 90 }}
                        transition={spring}
                      >
                        {icons.chevron}
                      </motion.span>
                    </button>
                  )}
                  {attrs.lineNumbers && <span className={s.num}>{i + 1}</span>}
                </div>
              ),
            )}
          </div>
          <div className={s.scroller}>
            <pre className={s.pre} spellCheck={false}>
              <NodeViewContent<'code'>
                as="code"
                className={lang ? `language-${lang}` : undefined}
                style={{ whiteSpace: 'pre' }}
              />
            </pre>
          </div>
        </div>
      </motion.div>
    </NodeViewWrapper>
  )
}
