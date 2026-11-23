/**
 * `==高亮==` 语法：micromark 分词 + mdast 转换，实现照搬 GFM 删除线（只认恰好两个 `=`）。
 * mdast 节点类型为 `mark`。
 */
import type { Parent, Parents, PhrasingContent } from 'mdast'
import type { CompileContext, Extension as FromMarkdownExtension, Token as MdToken } from 'mdast-util-from-markdown'
import type { ConstructName, Handle, Options as ToMarkdownExtension, State } from 'mdast-util-to-markdown'
import { splice } from 'micromark-util-chunked'
import { classifyCharacter } from 'micromark-util-classify-character'
import { resolveAll } from 'micromark-util-resolve-all'
import type { Code, Event, Extension, Resolver, State as MState, Token, TokenizeContext, Tokenizer } from 'micromark-util-types'

export interface Mark extends Parent {
  type: 'mark'
  children: PhrasingContent[]
}

declare module 'mdast' {
  interface PhrasingContentMap {
    mark: Mark
  }
  interface RootContentMap {
    mark: Mark
  }
}

declare module 'micromark-util-types' {
  interface TokenTypeMap {
    highlight: 'highlight'
    highlightSequence: 'highlightSequence'
    highlightSequenceTemporary: 'highlightSequenceTemporary'
    highlightText: 'highlightText'
  }
}

declare module 'mdast-util-to-markdown' {
  interface ConstructNameMap {
    highlight: 'highlight'
  }
}

const EQ = 61

export function highlightSyntax(): Extension {
  const tokenizer = { name: 'highlight', tokenize, resolveAll: resolve }
  return {
    text: { [EQ]: tokenizer },
    insideSpan: { null: [tokenizer] },
    attentionMarkers: { null: [EQ] },
  }
}

const resolve: Resolver = (events, context) => {
  let index = -1
  while (++index < events.length) {
    const ev = events[index]!
    if (ev[0] !== 'enter' || ev[1].type !== 'highlightSequenceTemporary' || !ev[1]._close) continue
    let open = index
    while (open--) {
      const o = events[open]!
      if (o[0] !== 'exit' || o[1].type !== 'highlightSequenceTemporary' || !o[1]._open) continue
      ev[1].type = 'highlightSequence'
      o[1].type = 'highlightSequence'
      const whole: Token = { type: 'highlight', start: { ...o[1].start }, end: { ...ev[1].end } }
      const text: Token = { type: 'highlightText', start: { ...o[1].end }, end: { ...ev[1].start } }
      const next: Event[] = [
        ['enter', whole, context],
        ['enter', o[1], context],
        ['exit', o[1], context],
        ['enter', text, context],
      ]
      const inside = context.parser.constructs.insideSpan.null
      if (inside) splice(next, next.length, 0, resolveAll(inside, events.slice(open + 1, index), context))
      splice(next, next.length, 0, [
        ['exit', text, context],
        ['enter', ev[1], context],
        ['exit', ev[1], context],
        ['exit', whole, context],
      ])
      splice(events, open - 1, index - open + 3, next)
      index = open + next.length - 2
      break
    }
  }
  for (const ev of events) if (ev[1].type === 'highlightSequenceTemporary') ev[1].type = 'data'
  return events
}

const tokenize: Tokenizer = function (this: TokenizeContext, effects, ok, nok) {
  const previous = this.previous
  const events = this.events
  let size = 0
  const more: MState = (code: Code) => {
    if (code === EQ) {
      if (size > 1) return nok(code)
      effects.consume(code)
      size++
      return more
    }
    if (size < 2) return nok(code)
    const token = effects.exit('highlightSequenceTemporary')
    const before = classifyCharacter(previous)
    const after = classifyCharacter(code)
    token._open = !after || (after === 2 && Boolean(before))
    token._close = !before || (before === 2 && Boolean(after))
    return ok(code)
  }
  return (code) => {
    if (previous === EQ && events[events.length - 1]![1].type !== 'characterEscape') return nok(code)
    effects.enter('highlightSequenceTemporary')
    return more(code)
  }
}

export function highlightFromMarkdown(): FromMarkdownExtension {
  return {
    canContainEols: ['mark'],
    enter: {
      highlight(this: CompileContext, token: MdToken) {
        this.enter({ type: 'mark', children: [] } as never, token)
      },
    },
    exit: {
      highlight(this: CompileContext, token: MdToken) {
        this.exit(token)
      },
    },
  }
}

const skip: ConstructName[] = ['autolink', 'destinationLiteral', 'destinationRaw', 'reference', 'titleQuote', 'titleApostrophe']

const handleMark = ((node: Mark, _parent: Parents | undefined, state: State, info) => {
  const tracker = state.createTracker(info)
  const exit = state.enter('highlight')
  let value = tracker.move('==')
  value += state.containerPhrasing(node as never, { ...tracker.current(), before: value, after: '=' })
  value += tracker.move('==')
  exit()
  return value
}) as Handle & { peek?: Handle }
handleMark.peek = () => '='

export function highlightToMarkdown(): ToMarkdownExtension {
  return {
    handlers: { mark: handleMark } as never,
    // 只转义连续的 ==，单个 = 保持原样（a = b）
    unsafe: [{ character: '=', after: '=', inConstruct: 'phrasing', notInConstruct: skip }],
  }
}
