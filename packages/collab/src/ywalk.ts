import type { Schema } from '@tiptap/pm/model'
import * as Y from 'yjs'

/** 一段连续文字及其写入者（Yjs clientID），ProseMirror 坐标 */
export interface AuthorSegment {
  from: number
  to: number
  client: number
}

type YNode = Y.XmlElement | Y.XmlText

const children = (t: Y.XmlFragment | Y.XmlElement) => t.toArray() as YNode[]

/**
 * 按 Y 结构推算 ProseMirror 坐标并逐段报告文字的写入者。
 * y-prosemirror 的映射：块 / 行内节点 ↔ XmlElement，连续文字 ↔ XmlText（样式是格式属性，不占位置）。
 * 叶子节点占 1，其余节点占 2 + 内容。结构与 schema 对不上时返回 null。
 */
export function authorSegments(fragment: Y.XmlFragment, schema: Schema): { segments: AuthorSegment[]; size: number } | null {
  const segments: AuthorSegment[] = []
  const push = (from: number, to: number, client: number) => {
    const last = segments[segments.length - 1]
    if (last && last.client === client && last.to === from) last.to = to
    else segments.push({ from, to, client })
  }
  const text = (t: Y.XmlText, pos: number) => {
    let p = pos
    for (let item = t._start; item; item = item.right) {
      if (item.deleted || !item.countable) continue
      push(p, p + item.length, item.id.client)
      p += item.length
    }
    return p - pos
  }
  const element = (el: Y.XmlElement, pos: number): number | null => {
    const type = schema.nodes[el.nodeName]
    if (!type) return null
    if (type.isLeaf) return 1
    let p = pos + 1
    for (const c of children(el)) {
      const n = c instanceof Y.XmlText ? text(c, p) : element(c, p)
      if (n == null) return null
      p += n
    }
    return p + 1 - pos
  }
  let p = 0
  for (const c of children(fragment)) {
    if (!(c instanceof Y.XmlElement)) return null
    const n = element(c, p)
    if (n == null) return null
    p += n
  }
  return { segments, size: p }
}

/** 按块 ID 找 Y 元素 */
export function findYBlock(fragment: Y.XmlFragment, id: string): Y.XmlElement | null {
  const visit = (t: Y.XmlFragment | Y.XmlElement): Y.XmlElement | null => {
    for (const c of children(t)) {
      if (!(c instanceof Y.XmlElement)) continue
      if (c.getAttribute('id') === id) return c
      const hit = visit(c)
      if (hit) return hit
    }
    return null
  }
  return visit(fragment)
}

/**
 * 块内文字偏移 → Y 相对位置。
 * 非文本块取其中第一个（offset 给定）或最后一个（offset 省略，即块末）文本块。
 */
export function blockRelativePosition(
  fragment: Y.XmlFragment,
  schema: Schema,
  id: string,
  offset?: number,
): Y.RelativePosition | null {
  const block = findYBlock(fragment, id)
  if (!block) return null
  const textblocks: Y.XmlElement[] = []
  const collect = (el: Y.XmlElement) => {
    if (schema.nodes[el.nodeName]?.isTextblock) textblocks.push(el)
    else for (const c of children(el)) if (c instanceof Y.XmlElement) collect(c)
  }
  collect(block)
  const tb = offset == null ? textblocks[textblocks.length - 1] : textblocks[0]
  if (!tb) return Y.createRelativePositionFromTypeIndex(block, 0)
  let rest = offset ?? Number.POSITIVE_INFINITY
  const kids = children(tb)
  for (let i = 0; i < kids.length; i++) {
    const c = kids[i]!
    const len = c instanceof Y.XmlText ? c.length : 1
    if (c instanceof Y.XmlText && rest <= len) return Y.createRelativePositionFromTypeIndex(c, rest)
    rest -= len
  }
  const last = kids[kids.length - 1]
  if (last instanceof Y.XmlText) return Y.createRelativePositionFromTypeIndex(last, last.length)
  return Y.createRelativePositionFromTypeIndex(tb, kids.length)
}
