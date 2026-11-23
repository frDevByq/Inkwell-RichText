import { type AttrsSpec, defaultOf, type ElementMeta } from '@inkwell/core'
import type { Schema } from '@tiptap/pm/model'

/** 不属于 defineBlock 的内置节点 / 样式占用的 directive 名 */
export const BUILTIN_TEXT = { underline: 'u', subscript: 'sub', superscript: 'sup' } as const
export const BUILTIN_FLOW = ['table', 'tr', 'td', 'th'] as const

export interface Context {
  schema: Schema
  /** 节点 / 样式名 → 元信息 */
  byName: Map<string, ElementMeta>
  /** 块级 directive（::name / :::name）→ 元信息 */
  flow: Map<string, ElementMeta>
  /** 行内 directive（:name）→ 元信息 */
  text: Map<string, ElementMeta>
}

export function createContext(schema: Schema, elements: ElementMeta[]): Context {
  const byName = new Map<string, ElementMeta>()
  const flow = new Map<string, ElementMeta>()
  const text = new Map<string, ElementMeta>()
  for (const e of elements) {
    if (!schema.nodes[e.name] && !schema.marks[e.name]) continue
    byName.set(e.name, e)
    const d = e.markdown.directive
    if (e.kind === 'block') {
      if (!flow.has(d)) flow.set(d, e)
    } else if (!text.has(d)) text.set(d, e)
  }
  return { schema, byName, flow, text }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** 与默认值不同的属性，转成 directive 的字符串属性 */
export function toDirectiveAttrs(spec: AttrsSpec, attrs: Record<string, unknown> | undefined, omit: readonly string[] = []) {
  const out: Record<string, string> = {}
  for (const [k, s] of Object.entries(spec)) {
    if (omit.includes(k)) continue
    const v = attrs?.[k]
    if (v === undefined || v === null || same(v, defaultOf(s))) continue
    out[k] = s.type === 'json' ? JSON.stringify(v) : String(v)
  }
  return out
}

/** 块 ID 注释：`<!-- @b_8f2a -->` */
export const ID_COMMENT = /^<!--\s*@([\w-]+)\s*-->$/
export const idComment = (id: string) => `<!-- @${id} -->`
