import type { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { defaultSelectionMenuItems } from './selectionItems'
import type { ContextMenuContext } from './store'
import { resolveMenuItems } from './store'

/** 只模拟选区菜单判定用到的编辑器字段 */
function fakeCtx(opts: { marks: string[]; editable?: boolean; comment?: boolean }): ContextMenuContext {
  const editor = {
    schema: { marks: Object.fromEntries(opts.marks.map((m) => [m, {}])), nodes: {} },
    isEditable: opts.editable ?? true,
    isActive: () => false,
    commands: opts.comment ? { startComment: () => true } : {},
  } as unknown as Editor
  return { editor, pos: 1, empty: false, target: null, event: undefined as unknown as MouseEvent }
}

const ids = (ctx: ContextMenuContext) => resolveMenuItems(defaultSelectionMenuItems, ctx).map((r) => r.item.id)

describe('defaultSelectionMenuItems', () => {
  it('schema 里没有的 mark 自动隐藏', () => {
    expect(ids(fakeCtx({ marks: ['bold', 'italic'] }))).toEqual(['bold', 'italic'])
  })

  it('没有 startComment 命令时不显示评论', () => {
    expect(ids(fakeCtx({ marks: ['bold'], comment: false }))).not.toContain('comment')
    expect(ids(fakeCtx({ marks: ['bold'], comment: true }))).toContain('comment')
  })

  it('只读时隐藏格式项，保留评论', () => {
    const r = ids(fakeCtx({ marks: ['bold', 'italic', 'code'], editable: false, comment: true }))
    expect(r).toEqual(['comment'])
  })
})
