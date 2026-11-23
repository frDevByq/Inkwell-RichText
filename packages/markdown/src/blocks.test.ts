import { createBlockNode, inkwellKit } from '@inkwell/core'
import { Editor, type Extensions } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { BlockOpError, createBlocks, getMarkdown, markdownToJSON } from './index'

const extensions: Extensions = [
  ...inkwellKit({ getMotion: () => ({}) as never }),
  createBlockNode({
    name: 'progress',
    attrs: { value: { type: 'number', default: 0, min: 0, max: 100 }, label: { type: 'string', default: '' } },
    agent: { description: '进度条' },
  }),
]

let editor: Editor | null = null
afterEach(() => {
  editor?.destroy()
  editor = null
})

const setup = async (md: string) => {
  editor = new Editor({ extensions, content: markdownToJSON(md, extensions) })
  await new Promise((r) => setTimeout(r, 0))
  return { editor, blocks: createBlocks(editor) }
}

/** 按顶层块顺序取 ID */
const topIds = (e: Editor) => {
  const out: string[] = []
  e.state.doc.forEach((n) => out.push(n.attrs.id as string))
  return out
}
const text = (e: Editor) => getMarkdown(e)

describe('blocks API', () => {
  it("after: 'end' 插到编辑器补的末尾空段落之前", async () => {
    const { editor, blocks } = await setup('# 标题')
    // TrailingNode 在末尾标题后补了一个空段落
    expect(editor.state.doc.lastChild?.type.name).toBe('paragraph')
    blocks.apply([{ op: 'insert', after: 'end', markdown: '追加' }])
    const types: string[] = []
    editor.state.doc.forEach((n) => types.push(`${n.type.name}:${n.textContent}`))
    expect(types).toEqual(['heading:标题', 'paragraph:追加', 'paragraph:'])
  })

  it('read 带 ID，get 取单块', async () => {
    const { editor, blocks } = await setup('# 标题\n\n段落\n\n- 一\n- 二\n')
    const [h, , list] = topIds(editor)
    const md = blocks.read()
    expect(md).toContain(`<!-- @${h} -->\n# 标题`)
    const item = editor.state.doc.child(2).child(1).attrs.id as string
    expect(blocks.get(item)).toBe(`- 二 <!-- @${item} -->`)
    expect(blocks.get(list!)).toContain('- 一')
    expect(blocks.get('b_none')).toBeNull()
    expect(blocks.manual()).toContain('Inkwell Markdown')
    expect(blocks.manual()).toContain('## progress')
  })

  it('insert / replace / delete / move', async () => {
    const { editor, blocks } = await setup('A\n\nB\n\nC\n')
    const [a, b, c] = topIds(editor)
    const r = blocks.apply([
      { op: 'insert', after: a!, markdown: '## 新标题\n\n::progress{value=40}' },
      { op: 'replace', id: b!, markdown: 'B2 **粗**' },
      { op: 'move', id: c!, after: 'start' },
    ])
    expect(r.ids[0]).toHaveLength(2)
    expect(r.ids[1]).toEqual([b])
    expect(text(editor)).toBe('C\n\nA\n\n## 新标题\n\n::progress{value=40}\n\nB2 **粗**\n')
    expect(topIds(editor)).toEqual([c, a, ...r.ids[0]!, b])
    blocks.apply([{ op: 'delete', id: r.ids[0]![1]! }, { op: 'insert', after: 'end', markdown: '尾' }])
    expect(text(editor)).toBe('C\n\nA\n\n## 新标题\n\nB2 **粗**\n\n尾\n')
  })

  it('整批原子执行，一步撤销', async () => {
    const { editor, blocks } = await setup('A\n\nB\n')
    const [a] = topIds(editor)
    const before = text(editor)
    expect(() =>
      blocks.apply([
        { op: 'replace', id: a!, markdown: 'X' },
        { op: 'delete', id: 'b_missing' },
      ]),
    ).toThrow(BlockOpError)
    expect(text(editor)).toBe(before)
    blocks.apply([
      { op: 'replace', id: a!, markdown: 'X' },
      { op: 'insert', after: 'end', markdown: 'Y' },
    ])
    expect(text(editor)).toBe('X\n\nB\n\nY\n')
    editor.commands.undo()
    expect(text(editor)).toBe(before)
  })

  it('patch 保留格式，多处命中需要 all', async () => {
    const { editor, blocks } = await setup('前 **重要内容** 后，内容，内容\n')
    const [p] = topIds(editor)
    blocks.apply([{ op: 'patch', id: p!, find: '重要内容', replace: '关键信息' }])
    expect(text(editor)).toBe('前 **关键信息** 后，内容，内容\n')
    expect(() => blocks.apply([{ op: 'patch', id: p!, find: '信', replace: 'x' }])).not.toThrow()
    expect(() => blocks.apply([{ op: 'patch', id: p!, find: '不存在', replace: 'x' }])).toThrow(/找不到/)
    blocks.apply([{ op: 'patch', id: p!, find: '前', replace: '先' }])
    expect(() => blocks.apply([{ op: 'patch', id: p!, find: '容', replace: 'x' }])).toThrow(/2 次/)
    blocks.apply([{ op: 'patch', id: p!, find: '容', replace: 'R', all: true }])
    expect(text(editor)).toBe('先 **关键x息** 后，内R，内R\n')
  })

  it('列表项：在项后插入、替换、移出列表', async () => {
    const { editor, blocks } = await setup('- 一\n- 二\n\n段落\n')
    const list = editor.state.doc.child(0)
    const one = list.child(0).attrs.id as string
    const two = list.child(1).attrs.id as string
    const r = blocks.apply([{ op: 'insert', after: one, markdown: '- 一点五\n- 一点七' }])
    expect(r.ids[0]).toHaveLength(2)
    expect(text(editor)).toBe('- 一\n- 一点五\n- 一点七\n- 二\n\n段落\n')
    blocks.apply([{ op: 'insert', after: two, markdown: '普通段落变成列表项' }])
    expect(text(editor)).toContain('- 二\n- 普通段落变成列表项\n')
    blocks.apply([{ op: 'replace', id: two, markdown: '- [x] 不同类型的项' }])
    expect(text(editor)).toContain('- 不同类型的项\n')
    blocks.apply([{ op: 'move', id: one, after: 'end' }])
    expect(text(editor)).toMatch(/段落\n\n- 一\n$/)
  })

  it('setAttrs 按声明规整，忽略 id 与未知属性', async () => {
    const { editor, blocks } = await setup('## 标题\n\n::progress{value=10}\n')
    const [h, p] = topIds(editor)
    blocks.apply([
      { op: 'setAttrs', id: h!, attrs: { level: 3, id: 'b_hack', foo: 1 } },
      { op: 'setAttrs', id: p!, attrs: { value: '150', label: '完成' } },
    ])
    expect(text(editor)).toBe('### 标题\n\n::progress{value=100 label=完成}\n')
    expect(topIds(editor)[0]).toBe(h)
  })

  it('片段里自带的 ID 不会抢占现有块', async () => {
    const { editor, blocks } = await setup('A\n')
    const [a] = topIds(editor)
    blocks.apply([{ op: 'insert', after: 'start', markdown: `<!-- @${a} -->\n复制来的` }])
    const ids = topIds(editor)
    expect(ids[1]).toBe(a)
    expect(ids[0]).not.toBe(a)
  })

  it('move 到自身内部报错', async () => {
    const { editor, blocks } = await setup('> 引用\n>\n> 第二段\n')
    const quote = topIds(editor)[0]!
    const inner = editor.state.doc.child(0).child(1).attrs.id as string
    expect(() => blocks.apply([{ op: 'move', id: quote, after: inner }])).toThrow(/自身内部/)
  })
})
