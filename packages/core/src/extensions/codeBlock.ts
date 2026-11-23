import type { NodeViewRenderer } from '@tiptap/core'
import CodeBlockLowlight, { type CodeBlockLowlightOptions } from '@tiptap/extension-code-block-lowlight'
import type { Node as PMNode } from '@tiptap/pm/model'
import { type EditorState, Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

/**
 * 按缩进计算可折叠区域：某行之后紧跟的非空行缩进更深，则从该行折叠到最后一个更深的行（不含尾部空行）。
 * 返回 头行 → 末行（0 基行号）。
 */
export function foldRanges(text: string, tabSize = 2): Map<number, number> {
  const lines = text.split('\n')
  const indent = lines.map((l) => {
    if (!l.trim()) return -1
    let n = 0
    for (const c of l) {
      if (c === ' ') n++
      else if (c === '\t') n += tabSize
      else break
    }
    return n
  })
  const out = new Map<number, number>()
  for (let i = 0; i < lines.length; i++) {
    const base = indent[i]!
    if (base < 0) continue
    let end = -1
    for (let j = i + 1; j < lines.length; j++) {
      const d = indent[j]!
      if (d < 0) continue
      if (d <= base) break
      end = j
    }
    if (end > i) out.set(i, end)
  }
  return out
}

/** 根据折叠头行号算出被隐藏的行（不含头行） */
export function hiddenLines(ranges: Map<number, number>, folded: Iterable<number>): Set<number> {
  const out = new Set<number>()
  for (const h of folded) {
    const end = ranges.get(h)
    if (end === undefined) continue
    for (let i = h + 1; i <= end; i++) out.add(i)
  }
  return out
}

interface Fold {
  /** 头行行首的绝对位置 */
  anchor: number
  /** 块起始位置（node 前） */
  block: number
  line: number
  /** 隐藏区间：头行行尾 → 末行行尾 */
  from: number
  to: number
}

interface FoldState {
  folds: Fold[]
  decorations: DecorationSet
}

type FoldMeta = { toggle: number } | { set: number[] }

export const codeFoldKey = new PluginKey<FoldState>('inkCodeFold')

const lineStarts = (text: string) => {
  const out = [0]
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') out.push(i + 1)
  return out
}

function resolveFolds(doc: PMNode, anchors: number[], typeName: string): Fold[] {
  const seen = new Set<number>()
  const folds: Fold[] = []
  const cache = new Map<number, { text: string; starts: number[]; ranges: Map<number, number> }>()
  for (const a of anchors) {
    if (a < 0 || a > doc.content.size) continue
    const $a = doc.resolve(a)
    const node = $a.parent
    if (node.type.name !== typeName) continue
    const start = $a.start()
    const block = start - 1
    let info = cache.get(block)
    if (!info) {
      const text = node.textContent
      info = { text, starts: lineStarts(text), ranges: foldRanges(text) }
      cache.set(block, info)
    }
    const offset = a - start
    let line = 0
    while (line + 1 < info.starts.length && info.starts[line + 1]! <= offset) line++
    const end = info.ranges.get(line)
    const anchor = start + info.starts[line]!
    if (end === undefined || seen.has(anchor)) continue
    seen.add(anchor)
    const lineEnd = (i: number) => start + (i + 1 < info.starts.length ? info.starts[i + 1]! - 1 : info.text.length)
    folds.push({ anchor, block, line, from: lineEnd(line), to: lineEnd(end) })
  }
  return folds.sort((x, y) => x.anchor - y.anchor)
}

function decorate(doc: PMNode, folds: Fold[]): DecorationSet {
  if (!folds.length) return DecorationSet.empty
  const decos: Decoration[] = []
  for (const f of folds) {
    decos.push(Decoration.inline(f.from, f.to, { class: 'ink-code-folded' }))
    decos.push(
      Decoration.widget(
        f.from,
        (view) => {
          const el = document.createElement('span')
          el.className = 'ink-code-fold-more'
          el.contentEditable = 'false'
          el.textContent = '⋯'
          el.title = '展开'
          el.addEventListener('mousedown', (e) => {
            e.preventDefault()
            view.dispatch(view.state.tr.setMeta(codeFoldKey, { toggle: f.anchor } satisfies FoldMeta))
          })
          return el
        },
        { side: -1, key: `fold-${f.anchor}`, ignoreSelection: true },
      ),
    )
  }
  return DecorationSet.create(doc, decos)
}

function codeFoldPlugin(typeName: string) {
  return new Plugin<FoldState>({
    key: codeFoldKey,
    state: {
      init: () => ({ folds: [], decorations: DecorationSet.empty }),
      apply(tr: Transaction, value: FoldState, _old: EditorState, state: EditorState): FoldState {
        const meta = tr.getMeta(codeFoldKey) as FoldMeta | undefined
        if (!meta && !tr.docChanged && !tr.selectionSet) return value
        if (!meta && !value.folds.length) return value
        let anchors = value.folds.map((f) => f.anchor)
        if (tr.docChanged) {
          anchors = anchors.flatMap((a) => {
            const r = tr.mapping.mapResult(a, 1)
            return r.deletedAcross ? [] : [r.pos]
          })
        }
        if (meta && 'set' in meta) anchors = meta.set
        else if (meta) {
          const hit = resolveFolds(state.doc, [meta.toggle], typeName)[0]
          const i = hit ? anchors.indexOf(hit.anchor) : -1
          if (i >= 0) anchors.splice(i, 1)
          else if (hit) anchors.push(hit.anchor)
        }
        let next = resolveFolds(state.doc, anchors, typeName)
        // 光标进入被隐藏的行：自动展开对应折叠
        const head = state.selection.head
        if (next.some((f) => head > f.from && head <= f.to)) {
          next = next.filter((f) => !(head > f.from && head <= f.to))
        }
        return { folds: next, decorations: decorate(state.doc, next) }
      },
    },
    props: {
      decorations: (state) => codeFoldKey.getState(state)?.decorations,
    },
  })
}

/** 某个代码块（node 前位置）当前折叠的头行号 */
export function getCodeFolds(state: EditorState, blockPos: number): number[] {
  return (codeFoldKey.getState(state)?.folds ?? []).filter((f) => f.block === blockPos).map((f) => f.line)
}

/** 切换折叠：pos 为目标行内任意位置 */
export const toggleCodeFold = (tr: Transaction, pos: number) => tr.setMeta(codeFoldKey, { toggle: pos } satisfies FoldMeta)

/** 直接设置某个代码块的折叠行（其他块保持不变） */
export function setCodeFolds(state: EditorState, blockPos: number, lines: number[]): Transaction {
  const node = state.doc.nodeAt(blockPos)
  const keep = (codeFoldKey.getState(state)?.folds ?? []).filter((f) => f.block !== blockPos).map((f) => f.anchor)
  const starts = node ? lineStarts(node.textContent) : []
  const add = lines.flatMap((l) => (starts[l] === undefined ? [] : [blockPos + 1 + starts[l]!]))
  return state.tr.setMeta(codeFoldKey, { set: [...keep, ...add] } satisfies FoldMeta)
}

export interface InkCodeBlockAttrs {
  language: string | null
  /** 标题 / 文件名 */
  title: string
  /** 高亮主题 id，null 用默认主题 */
  theme: string | null
  lineNumbers: boolean
}

/**
 * 代码块：CodeBlockLowlight + 标题 / 主题 / 行号属性 + 按缩进折叠行（视图状态，不进文档）。
 * 需要 configure({ lowlight })。
 */
export interface InkCodeBlockOptions extends CodeBlockLowlightOptions {
  /** 自定义 NodeView（React 层注入）；不再 extend 一层，避免 this.parent 链重复注册插件 */
  nodeView: NodeViewRenderer | null
}

export const InkCodeBlock = CodeBlockLowlight.extend<InkCodeBlockOptions>({
  addOptions() {
    return { ...this.parent!(), nodeView: null }
  },
  addNodeView() {
    return this.options.nodeView
  },
  addAttributes() {
    return {
      ...this.parent?.(),
      title: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-title') ?? '',
        renderHTML: (a) => (a.title ? { 'data-title': a.title } : {}),
      },
      theme: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-theme'),
        renderHTML: (a) => (a.theme ? { 'data-theme': a.theme } : {}),
      },
      lineNumbers: {
        default: true,
        parseHTML: (el) => el.getAttribute('data-line-numbers') !== 'false',
        renderHTML: (a) => (a.lineNumbers === false ? { 'data-line-numbers': 'false' } : {}),
      },
    }
  },
  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), codeFoldPlugin(this.name)]
  },
})
