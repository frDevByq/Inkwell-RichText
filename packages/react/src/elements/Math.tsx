import { InputRule } from '@tiptap/core'
import type { NodeType } from '@tiptap/pm/model'
import { type EditorState, NodeSelection, Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import katex from 'katex'
import { useMemo } from 'react'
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

// —— 行内公式的源码态：点开（或方向键移入）后还原成 `$…$` 文本，光标离开时收回成公式 ——

interface RawRange {
  from: number
  to: number
}

export const mathRawKey = new PluginKey<RawRange | null>('inkMathRaw')
type RawMeta = { set: RawRange | null }

const RAW = /^\$([^$]*)\$$/

/** 把 pos 处的行内公式节点换成 `$latex$` 文本；cursor 决定光标放在开头 $ 之后还是结尾 $ 之前 */
export function expandMath(tr: Transaction, pos: number, cursor: 'start' | 'end'): Transaction {
  const node = tr.doc.nodeAt(pos)
  if (!node || node.type.name !== 'mathInline') return tr
  const latex = String(node.attrs.latex ?? '')
  const text = `$${latex}$`
  tr.replaceWith(pos, pos + node.nodeSize, tr.doc.type.schema.text(text, node.marks))
  const range = { from: pos, to: pos + text.length }
  tr.setSelection(TextSelection.create(tr.doc, cursor === 'start' ? range.from + 1 : range.to - 1))
  return tr.setMeta(mathRawKey, { set: range } satisfies RawMeta).setMeta('addToHistory', false)
}

function rawText(state: EditorState, r: RawRange): string | null {
  if (r.from < 0 || r.to > state.doc.content.size || r.from >= r.to) return null
  if (state.doc.resolve(r.from).parent !== state.doc.resolve(r.to).parent) return null
  return state.doc.textBetween(r.from, r.to)
}

/** 收回：文本仍是 `$…$` 就换回公式节点，否则保持为普通文本 */
function collapse(tr: Transaction, r: RawRange, type: NodeType, state: EditorState): Transaction {
  const m = rawText(state, r)?.match(RAW)
  if (m && m[1]!.trim()) {
    const marks = state.doc.resolve(r.from + 1).marks()
    tr.replaceWith(tr.mapping.map(r.from, 1), tr.mapping.map(r.to, -1), type.create({ latex: m[1] }, null, marks))
  }
  return tr.setMeta(mathRawKey, { set: null } satisfies RawMeta).setMeta('addToHistory', false)
}

const inside = (r: RawRange, state: EditorState) => {
  const { from, to } = state.selection
  return from > r.from && to < r.to
}

function mathRawPlugin(type: NodeType) {
  return new Plugin<RawRange | null>({
    key: mathRawKey,
    state: {
      init: () => null,
      apply(tr, value) {
        const meta = tr.getMeta(mathRawKey) as RawMeta | undefined
        if (meta) return meta.set
        if (!value || !tr.docChanged) return value
        const from = tr.mapping.map(value.from, 1)
        const to = tr.mapping.map(value.to, -1)
        return from < to ? { from, to } : null
      },
    },
    appendTransaction(trs, oldState, state) {
      if (!trs.some((t) => t.docChanged || t.selectionSet)) return null
      if (trs.some((t) => t.getMeta(mathRawKey))) return null
      const raw = mathRawKey.getState(state)
      const sel = state.selection
      // 方向键 / 程序选中了行内公式：展开
      if (sel instanceof NodeSelection && sel.node.type === type) {
        let tr = state.tr
        if (raw) tr = collapse(tr, raw, type, state)
        const pos = tr.mapping.map(sel.from)
        const fromRight = oldState.selection.from > sel.from
        return expandMath(tr, pos, fromRight ? 'end' : 'start')
      }
      if (raw && !inside(raw, state)) return collapse(state.tr, raw, type, state)
      return null
    },
    props: {
      handleKeyDown(view, event) {
        const raw = mathRawKey.getState(view.state)
        if (!raw || !inside(raw, view.state)) return false
        if (event.key !== 'Enter' && event.key !== 'Escape') return false
        // Enter / Esc：收回成公式，光标放到它后面
        event.preventDefault()
        const tr = collapse(view.state.tr, raw, type, view.state)
        const after = tr.mapping.map(raw.to, 1)
        view.dispatch(tr.setSelection(TextSelection.create(tr.doc, Math.min(after, tr.doc.content.size))))
        return true
      },
      decorations(state) {
        const raw = mathRawKey.getState(state)
        if (!raw) return null
        const text = rawText(state, raw)
        if (text == null) return null
        const latex = text.match(RAW)?.[1] ?? ''
        return DecorationSet.create(state.doc, [
          Decoration.inline(raw.from, raw.to, { class: 'ink-math-raw' }),
          Decoration.widget(
            raw.to,
            () => {
              const el = document.createElement('span')
              el.className = 'ink-math-preview'
              el.contentEditable = 'false'
              const box = document.createElement('span')
              box.className = 'ink-math-preview-box'
              const { html, error } = renderMath(latex.trim() || '\\square', false)
              box.innerHTML = html
              if (error) box.dataset.error = ''
              el.appendChild(box)
              return el
            },
            { side: 1, key: `math-preview-${latex}`, ignoreSelection: true },
          ),
        ])
      },
    },
  })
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
          autoFocus={!latex}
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

/** 行内公式：输入 `$x^2$` 自动转换；点击或方向键移入时还原成 `$…$` 源码编辑，光标离开自动收回 */
export const MathInline = defineInline({
  name: 'mathInline',
  attrs: { latex: { type: 'string', default: '', description: 'LaTeX 源码' } },
  markdown: { directive: 'math' },
  slash: { title: '行内公式', icon: mathIcon, keywords: ['math', 'inline', 'hngs', 'hangnei'], group: '行内', attrs: { latex: 'x^2' } },
  agent: { description: '行内 LaTeX 公式', example: '$x^2$' },
  extend: {
    addProseMirrorPlugins() {
      return [mathRawPlugin(this.type)]
    },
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
  render: function MathInlineView({ attrs, editable, editor, getPos }) {
    const latex = attrs.latex
    const { html, error } = useMemo(() => renderMath(latex || '\\square', false), [latex])
    return (
      <span
        className={s.mathInline}
        data-error={error ? '' : undefined}
        title={error ?? undefined}
        data-ink-interactive=""
        onMouseDown={(e) => {
          if (!editable) return
          // 自己处理点击，直接展开成 $…$ 源码（交给 PM 的话 mouseup 时还会再改一次选区）
          e.preventDefault()
          const pos = getPos()
          if (pos == null) return
          editor.view.focus()
          editor.view.dispatch(expandMath(editor.state.tr, pos, 'end'))
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    )
  },
})
