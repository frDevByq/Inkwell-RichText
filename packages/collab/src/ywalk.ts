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

/* ------------------------------------------------------------------ */
/* ProseMirror 坐标 ⇄ Y 相对位置：不依赖编辑器的绑定映射，Agent 与编辑器共用 */

function sizeOf(c: YNode, schema: Schema): number | null {
  if (c instanceof Y.XmlText) return c.length
  const type = schema.nodes[c.nodeName]
  if (!type) return null
  if (type.isLeaf) return 1
  let n = 2
  for (const k of children(c)) {
    const s = sizeOf(k, schema)
    if (s == null) return null
    n += s
  }
  return n
}

/**
 * ProseMirror 坐标 → Y 相对位置。
 * assoc ≥ 0 贴住右侧字符（范围起点），< 0 贴住左侧字符（范围终点），这样在边界输入不会把范围撑大。
 */
export function relativeFromPm(fragment: Y.XmlFragment, schema: Schema, pos: number, assoc = 0): Y.RelativePosition | null {
  const visit = (container: Y.XmlFragment | Y.XmlElement, start: number): Y.RelativePosition | null => {
    let p = start
    const kids = children(container)
    for (let i = 0; i < kids.length; i++) {
      const c = kids[i]!
      if (c instanceof Y.XmlText) {
        if (pos >= p && pos <= p + c.length) return Y.createRelativePositionFromTypeIndex(c, pos - p, assoc)
        p += c.length
        continue
      }
      if (pos === p) return Y.createRelativePositionFromTypeIndex(container, i, assoc)
      const size = sizeOf(c, schema)
      if (size == null) return null
      if (pos > p && pos < p + size) return visit(c, p + 1)
      p += size
    }
    return pos === p ? Y.createRelativePositionFromTypeIndex(container, kids.length, assoc) : null
  }
  return visit(fragment, 0)
}

/** 类型本身或任一祖先已被删除 */
export function isDeletedType(type: Y.AbstractType<unknown>): boolean {
  for (let item = type._item; item; item = (item.parent as Y.AbstractType<unknown>)._item) if (item.deleted) return true
  return false
}

/** Y 相对位置 → ProseMirror 坐标；所在结构已删除或不在正文里时返回 null */
export function pmFromRelative(fragment: Y.XmlFragment, schema: Schema, rel: Y.RelativePosition): number | null {
  const ydoc = fragment.doc
  if (!ydoc) return null
  const abs = Y.createAbsolutePositionFromRelativePosition(rel, ydoc)
  if (!abs || isDeletedType(abs.type)) return null
  const target = abs.type
  const visit = (container: Y.XmlFragment | Y.XmlElement, start: number): number | null => {
    let p = start
    const kids = children(container)
    for (let i = 0; i < kids.length; i++) {
      if (container === target && i === abs.index) return p
      const c = kids[i]!
      if (c === target && c instanceof Y.XmlText) return p + abs.index
      const size = sizeOf(c, schema)
      if (size == null) return null
      if (c instanceof Y.XmlElement && size > 1) {
        const hit = visit(c, p + 1)
        if (hit != null) return hit
      }
      p += size
    }
    return container === target && abs.index >= kids.length ? p : null
  }
  return visit(fragment, 0)
}

/** 正文的 ProseMirror 大小（与编辑器文档对比，结构不一致时不要信任坐标换算） */
export function fragmentSize(fragment: Y.XmlFragment, schema: Schema): number | null {
  let n = 0
  for (const c of children(fragment)) {
    const s = sizeOf(c, schema)
    if (s == null) return null
    n += s
  }
  return n
}
