import { InputRule } from '@tiptap/core'
import katex from 'katex'
import { useEffect, useMemo, useRef } from 'react'
import { defineBlock, defineInline } from '../define'
import s from './elements.module.css'
import { svgIcon } from './icon'
import { exitNode, selectNode, SourcePanel } from './SourcePanel'

/** KaTeX 输出 MathML：浏览器原生排版，不需要额外 CSS 和字体 */
export function renderMath(latex: string, display: boolean): { html: string; error: string | null } {
  try {
    return { html: katex.renderToString(latex, { displayMode: display, output: 'mathml', throwOnError: true, strict: 'ignore' }), error: null }
  } catch (e) {
    return {
      html: katex.renderToString(latex, { displayMode: display, output: 'mathml', throwOnError: false, strict: 'ignore' }),
      error: e instanceof Error ? e.message.replace(/^KaTeX parse error: /, '') : String(e),
    }
  }
}

const mathIcon = svgIcon(<path d="M5 6h9M5 6l5 6-5 6h9M16 13l4 5M20 13l-4 5" />)

/** 块级公式：`$$` 加空格；Markdown 为 `$$\n…\n$$` */
export const MathBlock = defineBlock({
  name: 'mathBlock',
  attrs: { latex: { type: 'string', default: '', description: 'LaTeX 源码' } },
  markdown: { directive: 'math' },
  slash: { title: '公式', icon: mathIcon, keywords: ['math', 'latex', 'katex', 'gongshi', 'gs'], group: '块' },
  inputRule: { find: /^\$\$\s$/ },
  agent: { description: '块级 LaTeX 公式（KaTeX 语法）', example: '$$\nE = mc^2\n$$' },
  render: function MathBlockView({ attrs, updateAttrs, selected, editable, editor, getPos }) {
    const latex = attrs.latex
    const { html, error } = useMemo(() => renderMath(latex, true), [latex])
    const editing = editable && (selected || !latex)
    return (
      <div className={s.math} data-editing={editing || undefined} contentEditable={false}>
        <div
          className={s.mathView}
          data-empty={!latex || undefined}
          data-ink-interactive=""
          onMouseDown={(e) => {
            if (!editable) return
            e.preventDefault()
            selectNode(editor, getPos)
          }}
          // biome-ignore lint: KaTeX 输出
          dangerouslySetInnerHTML={{ __html: latex ? html : '' }}
        />
        {!latex && <div className={s.placeholder}>输入 LaTeX 公式</div>}
        <SourcePanel
          open={editing}
          autoFocus={!latex || selected}
          value={latex}
          label="LaTeX 源码"
          placeholder="E = mc^2"
          error={latex ? error : null}
          onChange={(v) => updateAttrs({ latex: v })}
          onDone={() => exitNode(editor, getPos)}
        />
      </div>
    )
  },
})

/** 行内公式：输入 `$x^2$` 自动转换 */
export const MathInline = defineInline({
  name: 'mathInline',
  attrs: { latex: { type: 'string', default: '', description: 'LaTeX 源码' } },
  markdown: { directive: 'math' },
  slash: { title: '行内公式', icon: mathIcon, keywords: ['math', 'inline', 'hngs', 'hangnei'], group: '行内', attrs: { latex: 'x^2' } },
  agent: { description: '行内 LaTeX 公式', example: '$x^2$' },
  extend: {
    addInputRules() {
      // 两侧 $ 紧贴非空白字符，避免「$5 和 $6」这类金额误触发
      return [
        new InputRule({
          find: /(?:^|[^\\$])(\$([^\s$](?:[^$]*[^\s$])?)\$)$/,
          handler: ({ state, range, match }) => {
            const full = match[1]!
            const from = range.to - full.length
            state.tr.replaceWith(from, range.to, this.type.create({ latex: match[2] }))
          },
        }),
      ]
    },
  },
  render: function MathInlineView({ attrs, updateAttrs, selected, editable, editor, getPos }) {
    const latex = attrs.latex
    const { html, error } = useMemo(() => renderMath(latex || '\\square', false), [latex])
    const editing = editable && selected
    const input = useRef<HTMLInputElement | null>(null)
    // 点击触发选中时，mousedown 的默认行为会把焦点还给编辑器：等一帧再聚焦
    useEffect(() => {
      if (!editing) return
      const id = requestAnimationFrame(() => input.current?.focus({ preventScroll: true }))
      return () => cancelAnimationFrame(id)
    }, [editing])
    return (
      <span className={s.mathInline} data-editing={editing || undefined} data-error={error ? '' : undefined} title={error ?? undefined}>
        <span
          data-ink-interactive=""
          onMouseDown={(e) => {
            if (!editable) return
            // 自己处理点击：交给 PM 的话它会在 mouseup 时把焦点抢回编辑器
            e.preventDefault()
            selectNode(editor, getPos)
          }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
        {editing && (
          <input
            ref={input}
            className={s.mathInput}
            value={latex}
            size={Math.max(4, latex.length + 1)}
            spellCheck={false}
            aria-label="LaTeX 源码"
            onChange={(e) => updateAttrs({ latex: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') {
                e.preventDefault()
                exitNode(editor, getPos)
              }
            }}
          />
        )}
      </span>
    )
  },
})
