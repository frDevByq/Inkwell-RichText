import { inkwellKit } from '@inkwell/core'
import { markdownOf, markdownToJSON } from '@inkwell/markdown'
import { Editor, type Extensions, getSchema } from '@tiptap/core'
import * as Y from 'yjs'
import { afterEach, describe, expect, it } from 'vitest'
import {
  commentRange,
  commentsKey,
  commentsToMarkdown,
  createAnchor,
  createInkwellDoc,
  fragmentSize,
  InkCollab,
  type InkwellDoc,
  joinAgent,
  mentionsIn,
  pmFromRelative,
  relativeFromPm,
  type MentionEvent,
} from './index'

const base: Extensions = inkwellKit({ getMotion: () => ({ enabled: false }) as never, history: false })
const schema = getSchema(base)
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const c of cleanup.splice(0)) c()
})

const newDoc = (id = 'd') => {
  const doc = createInkwellDoc({ id, autoVersion: false, user: { id: 'u_me', name: '我' } })
  cleanup.push(() => doc.destroy())
  return doc
}

const mount = async (doc: InkwellDoc, md?: string) => {
  if (md) await doc.seed(markdownToJSON(md, base), schema)
  const editor = new Editor({ extensions: [...base, InkCollab.configure({ doc, getMotion: () => ({ enabled: false }) as never })] })
  cleanup.unshift(() => editor.destroy())
  await tick()
  return editor
}

const env = (editor: Editor) => ({ schema: editor.schema, markdown: () => markdownOf(editor), elements: () => [] })

/** 文字在文档里的位置 */
const find = (editor: Editor, text: string) => {
  let at = -1
  editor.state.doc.descendants((n, pos) => {
    if (at >= 0 || !n.isText) return at < 0
    const i = n.text!.indexOf(text)
    if (i >= 0) at = pos + i
    return false
  })
  if (at < 0) throw new Error(`找不到 ${text}`)
  return { from: at, to: at + text.length }
}

describe('坐标换算', () => {
  it('relativeFromPm / pmFromRelative 往返', async () => {
    const doc = newDoc()
    const editor = await mount(doc, '# 标题\n\n- 一项 **粗** 文字\n- 二项\n\n> 引用')
    // 编辑器补的末尾空段落不一定在 Y 里
    const size = fragmentSize(doc.fragment, schema)!
    expect(size).toBeLessThanOrEqual(editor.state.doc.content.size)
    for (let pos = 0; pos <= size; pos++) {
      const rel = relativeFromPm(doc.fragment, schema, pos)
      expect(rel, `pos ${pos}`).not.toBeNull()
      expect(pmFromRelative(doc.fragment, schema, rel!), `pos ${pos}`).toBe(pos)
    }
  })
})

describe('评论', () => {
  it('锚点随前后增删移动；文字删光后脱离', async () => {
    const doc = newDoc()
    const editor = await mount(doc, '前面的文字，被评论的文字，后面')
    const r = find(editor, '被评论的文字')
    editor.commands.setTextSelection(r)
    expect(editor.commands.startComment()).toBe(true)
    expect(editor.commands.submitComment('这里要改')).toBe(true)
    const [t] = doc.comments.list()
    expect(t!.anchor.quote).toBe('被评论的文字')
    expect(t!.messages[0]!.body).toBe('这里要改')
    expect(commentsKey.getState(editor.state)!.active).toBe(t!.id)
    await tick()
    expect(commentsKey.getState(editor.state)!.ranges).toEqual([{ id: t!.id, ...r }])

    // 前面插入、边界输入都不撑大范围
    editor.commands.insertContentAt(1, '新增')
    editor.commands.insertContentAt(find(editor, '被评论的文字').to, '尾')
    await tick()
    const range = commentRange(doc.fragment, schema, doc.comments.get(t!.id)!.anchor)!
    expect(editor.state.doc.textBetween(range.from, range.to)).toBe('被评论的文字')
    expect(commentsKey.getState(editor.state)!.ranges[0]).toEqual({ id: t!.id, ...range })

    editor.commands.deleteRange(find(editor, '被评论的文字'))
    await tick()
    const after = doc.comments.get(t!.id)!
    expect(after.detached).toBe(true)
    expect(after.anchor.quote).toBe('被评论的文字')
    expect(commentsKey.getState(editor.state)!.ranges).toEqual([])
  })

  it('删掉锚定文字后撤销：评论重新挂回', async () => {
    const doc = newDoc()
    const editor = await mount(doc, '开头，要评论的话，结尾')
    editor.commands.setTextSelection(find(editor, '要评论的话'))
    editor.commands.startComment()
    editor.commands.submitComment('意见')
    const id = doc.comments.list()[0]!.id
    await tick()
    editor.commands.deleteRange(find(editor, '要评论的话'))
    await tick()
    expect(doc.comments.get(id)!.detached).toBe(true)
    editor.commands.undo()
    await tick()
    expect(doc.comments.get(id)!.detached).toBe(false)
    const r = commentsKey.getState(editor.state)!.ranges[0]!
    expect(editor.state.doc.textBetween(r.from, r.to)).toBe('要评论的话')
  })

  it('线程：回复、表情、解决与重开、删除', () => {
    const doc = newDoc()
    const anchor = { from: null, to: null, block: null, quote: 'x' }
    const t = doc.comments.create({ anchor, body: '第一条' })
    const m = doc.comments.reply(t.id, '第二条')
    doc.comments.react(t.id, m.id, '👍')
    doc.comments.react(t.id, m.id, '👍', 'u_other')
    expect(doc.comments.get(t.id)!.messages[1]!.reactions).toEqual([{ emoji: '👍', users: ['u_me', 'u_other'] }])
    doc.comments.react(t.id, m.id, '👍')
    expect(doc.comments.get(t.id)!.messages[1]!.reactions).toEqual([{ emoji: '👍', users: ['u_other'] }])

    doc.comments.resolve(t.id)
    expect(doc.comments.get(t.id)).toMatchObject({ resolved: true, resolvedBy: 'u_me' })
    doc.comments.reply(t.id, '又有问题')
    expect(doc.comments.get(t.id)!.resolved).toBe(false)

    doc.comments.edit(t.id, m.id, '改过的')
    expect(doc.comments.get(t.id)!.messages[1]).toMatchObject({ body: '改过的', editedAt: expect.any(Number) })
    doc.comments.removeMessage(t.id, m.id)
    expect(doc.comments.get(t.id)!.messages.map((x) => x.body)).toEqual(['第一条', '又有问题'])
    doc.comments.remove(t.id)
    expect(doc.comments.list()).toEqual([])
  })

  it('并发回复互不覆盖', () => {
    const a = newDoc('a')
    const b = newDoc('b')
    const t = a.comments.create({ anchor: { from: null, to: null, block: null, quote: '' }, body: '起' })
    Y.applyUpdate(b.ydoc, Y.encodeStateAsUpdate(a.ydoc))
    a.comments.reply(t.id, '甲')
    b.comments.reply(t.id, '乙')
    Y.applyUpdate(b.ydoc, Y.encodeStateAsUpdate(a.ydoc))
    Y.applyUpdate(a.ydoc, Y.encodeStateAsUpdate(b.ydoc))
    expect(a.comments.get(t.id)!.messages.map((m) => m.body).sort()).toEqual(['乙', '甲', '起'].sort())
    expect(a.comments.get(t.id)).toEqual(b.comments.get(t.id))
  })

  it('@ 提及：本机与进程内 Agent 触发，远端同步来的不触发', async () => {
    const doc = newDoc()
    const editor = await mount(doc, '正文')
    const agent = joinAgent(doc, { id: 'a_1', name: '墨小助' }, env(editor))
    cleanup.unshift(() => agent.leave())
    expect(mentionsIn('@墨小助 看看', doc.users())).toEqual(['a_1'])

    const seen: MentionEvent[] = []
    const mine: MentionEvent[] = []
    doc.comments.onMention((e) => seen.push(e))
    agent.onMention((e) => mine.push(e))
    const t = doc.comments.create({ anchor: { from: null, to: null, block: null, quote: '' }, body: '@墨小助 帮我看看' })
    expect(seen.map((e) => e.user.id)).toEqual(['a_1'])
    expect(mine[0]!.thread.id).toBe(t.id)

    agent.reply(t.id, '好的，@我 已处理')
    expect(seen.map((e) => e.user.id)).toEqual(['a_1', 'u_me'])
    expect(mine).toHaveLength(1)

    // 另一个对等端同步过来的消息不触发
    const other = new Y.Doc()
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc.ydoc))
    other.transact(() => {
      const arr = (other.getMap('comments').get(t.id) as Y.Map<unknown>).get('messages') as Y.Array<Y.Map<unknown>>
      const m = new Y.Map<unknown>()
      m.set('id', 'm_x')
      m.set('by', 'u_x')
      m.set('at', 1)
      m.set('body', new Y.Text('@墨小助 远端'))
      m.set('mentions', ['a_1'])
      arr.push([m])
    })
    Y.applyUpdate(doc.ydoc, Y.encodeStateAsUpdate(other), 'remote')
    expect(doc.comments.get(t.id)!.messages).toHaveLength(3)
    expect(mine).toHaveLength(1)
  })

  it('Agent：comment 块操作、流式回复、read 附带评论', async () => {
    const doc = newDoc()
    const editor = await mount(doc, '第一段落\n\n第二段里有个错别字')
    const agent = joinAgent(doc, { id: 'a_1', name: '墨小助' }, env(editor))
    cleanup.unshift(() => agent.leave())
    const id = /<!-- @(b_\w+) -->\n第二段/.exec(agent.read())![1]!

    const res = agent.apply([
      { op: 'insert', after: 'start', markdown: '新的开头' },
      { op: 'comment', anchor: { id, quote: '错别字' }, body: '这里有个错别字' },
    ])
    const tid = res.ids[1]![0]!
    await tick()
    const t = doc.comments.get(tid)!
    expect(t).toMatchObject({ createdBy: 'a_1', anchor: { block: id, quote: '错别字' } })
    const r = commentRange(doc.fragment, schema, t.anchor)!
    expect(editor.state.doc.textBetween(r.from, r.to)).toBe('错别字')
    expect(commentsKey.getState(editor.state)!.ranges.map((x) => x.id)).toEqual([tid])

    expect(() => agent.apply([{ op: 'comment', anchor: { id, quote: '没有的' }, body: 'x' }])).toThrow(/找不到/)
    // 整块
    const whole = agent.apply([{ op: 'comment', anchor: { id }, body: '整段' }]).ids[0]![0]!
    expect(doc.comments.get(whole)!.anchor.quote).toBe('第二段里有个错别字')

    const s = agent.replyStream(tid)
    expect(doc.peers().find((p) => p.user.id === 'a_1')?.replying).toBe(tid)
    s.write('已')
    s.write('修正')
    expect(doc.comments.get(tid)!.messages[1]!.body).toBe('已修正')
    s.end()
    expect(doc.peers().find((p) => p.user.id === 'a_1')?.replying).toBeNull()

    const md = agent.read({ comments: true, ids: false })
    expect(md).toContain('::::comments')
    expect(md).toContain(`:::thread{id=${tid} block=${id} quote="错别字"}`)
    expect(md).toMatch(/\*\*墨小助\*\*（[\d\- :]+）：这里有个错别字/)
    // 导出的评论块再导入时忽略
    expect(markdownOf(editor).parse(md).doc.content!.length).toBe(3)
  })

  it('块 API 在没有协作文档时拒绝 comment', async () => {
    const { createBlocks } = await import('@inkwell/markdown')
    const editor = new Editor({ extensions: base, content: markdownToJSON('段落', base) })
    cleanup.unshift(() => editor.destroy())
    const id = editor.state.doc.firstChild!.attrs.id as string
    expect(() => createBlocks(editor).apply([{ op: 'comment', anchor: { id }, body: 'x' }])).toThrow(/协作文档/)
  })

  it('createAnchor 记下最内层块 ID', async () => {
    const doc = newDoc()
    const editor = await mount(doc, '- 列表项文字')
    const r = find(editor, '项文')
    const a = createAnchor(doc.fragment, editor.state.doc, r.from, r.to)!
    const item = editor.state.doc.firstChild!.firstChild!
    expect(a.block).toBe(item.attrs.id)
    expect(commentsToMarkdown([], () => '')).toBe('')
  })
})
