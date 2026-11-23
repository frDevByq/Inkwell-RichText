import { useEffect, useId, useState } from 'react'
import { useInkwell } from '../context'
import { defineBlock } from '../define'
import s from './elements.module.css'
import { svgIcon } from './icon'
import { exitNode, selectNode, SourcePanel } from './SourcePanel'

type MermaidApi = typeof import('mermaid').default
let loading: Promise<MermaidApi> | null = null
/** 懒加载：mermaid 体积较大，只在文档里真的出现图表时才加载 */
const loadMermaid = () => (loading ??= import('mermaid').then((m) => m.default))

let lastTheme = ''
let seq = 0
let queue: Promise<unknown> = Promise.resolve()

/** mermaid.render 共享全局状态，串行执行 */
function render(code: string, id: string, theme: 'neutral' | 'dark'): Promise<string> {
  const job = queue.then(async () => {
    const mermaid = await loadMermaid()
    if (lastTheme !== theme) {
      mermaid.initialize({ startOnLoad: false, theme, securityLevel: 'strict', fontFamily: 'inherit' })
      lastTheme = theme
    }
    // 每次用新 id：mermaid.render 会先删除页面上同 id 的元素（也就是正在显示的上一张图）
    const rid = `${id}-${++seq}`
    try {
      const { svg } = await mermaid.render(rid, code)
      return svg
    } finally {
      document.getElementById(`d${rid}`)?.remove()
    }
  })
  queue = job.catch(() => {})
  return job
}

const DEFAULT = 'flowchart LR\n  A[想法] --> B[草稿]\n  B --> C{满意？}\n  C -- 是 --> D[发布]\n  C -- 否 --> B'

/** Mermaid 图表：`::mermaid{code="…"}`；选中时下方展开源码 */
export const Mermaid = defineBlock({
  name: 'mermaid',
  attrs: { code: { type: 'string', default: '', description: 'Mermaid 源码' } },
  slash: {
    title: 'Mermaid 图表',
    icon: svgIcon(
      <>
        <rect x="3" y="4" width="7" height="5" rx="1.5" />
        <rect x="14" y="15" width="7" height="5" rx="1.5" />
        <path d="M6.5 9v4a2 2 0 0 0 2 2H14" />
      </>,
    ),
    keywords: ['mermaid', 'diagram', 'chart', 'flow', 'liuchengtu', 'lct', 'tubiao'],
    group: '块',
    attrs: { code: DEFAULT },
  },
  agent: {
    description: 'Mermaid 图表（flowchart / sequenceDiagram / gantt 等），Markdown 中写作 mermaid 代码块',
    example: '```mermaid\nflowchart LR\n  A --> B\n```',
  },
  render: function MermaidView({ attrs, updateAttrs, selected, editable, editor, getPos }) {
    const { scheme } = useInkwell()
    const code = attrs.code
    const id = `ink-mermaid-${useId().replace(/[^\w-]/g, '')}`
    const [svg, setSvg] = useState('')
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
      if (!code.trim()) {
        setSvg('')
        setError(null)
        return
      }
      let alive = true
      const t = setTimeout(() => {
        render(code, id, scheme === 'dark' ? 'dark' : 'neutral').then(
          (out) => {
            if (!alive) return
            setSvg(out)
            setError(null)
          },
          (e: unknown) => {
            if (!alive) return
            setError(e instanceof Error ? e.message : String(e))
          },
        )
      }, 240)
      return () => {
        alive = false
        clearTimeout(t)
      }
    }, [code, id, scheme])

    const editing = editable && (selected || !code)
    return (
      <div className={s.diagram} data-editing={editing || undefined} contentEditable={false}>
        <div
          className={s.diagramView}
          data-ink-interactive=""
          onMouseDown={(e) => {
            if (!editable) return
            e.preventDefault()
            selectNode(editor, getPos)
          }}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
        {!svg && <div className={s.placeholder}>{error ? '图表语法有误' : code ? '渲染中…' : '输入 Mermaid 源码'}</div>}
        <SourcePanel
          open={editing}
          autoFocus={!code}
          value={code}
          label="Mermaid 源码"
          placeholder={'flowchart LR\n  A --> B'}
          error={error}
          onChange={(v) => updateAttrs({ code: v })}
          onDone={() => exitNode(editor, getPos)}
        />
      </div>
    )
  },
})
