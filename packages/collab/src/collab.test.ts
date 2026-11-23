import 'fake-indexeddb/auto'
import { inkwellKit } from '@inkwell/core'
import { createBlocks, getMarkdown, markdownOf, markdownToJSON } from '@inkwell/markdown'
import { Editor, type Extensions, getSchema } from '@tiptap/core'
import * as Y from 'yjs'
import { afterEach, describe, expect, it } from 'vitest'
import {
  authorSegments,
  broadcastChannelTransport,
  createInkwellDoc,
  diffBlocks,
  indexedDBPersistence,
  InkCollab,
  type InkwellDoc,
  joinAgent,
  memoryPersistence,
} from './index'

const base: Extensions = inkwellKit({ getMotion: () => ({ enabled: false }) as never, history: false })
const schema = getSchema(base)
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const c of cleanup.splice(0)) c()
})

const newDoc = (id = 'd', opts: Partial<Parameters<typeof createInkwellDoc>[0]> = {}) => {
  const doc = createInkwellDoc({ id, autoVersion: false, user: { id: 'u_me', name: '我' }, ...opts })
  cleanup.push(() => doc.destroy())
  return doc
}

const mount = async (doc: InkwellDoc) => {
  const editor = new Editor({
    extensions: [...base, InkCollab.configure({ doc, getMotion: () => ({ enabled: false }) as never })],
  })
  cleanup.unshift(() => editor.destroy())
  await tick()
  return editor
}

const env = (editor: Editor) => ({
  schema: editor.schema,
  markdown: () => markdownOf(editor),
  elements: () => [],
})

/** 两个文档互相转发 update（模拟传输层） */
const link = (a: InkwellDoc, b: InkwellDoc) => {
  const A = { from: 'a' }
  const B = { from: 'b' }
  a.ydoc.on('update', (u: Uint8Array, o: unknown) => o !== B && Y.applyUpdate(b.ydoc, u, A))
  b.ydoc.on('update', (u: Uint8Array, o: unknown) => o !== A && Y.applyUpdate(a.ydoc, u, B))
  Y.applyUpdate(b.ydoc, Y.encodeStateAsUpdate(a.ydoc), A)
  Y.applyUpdate(a.ydoc, Y.encodeStateAsUpdate(b.ydoc), B)
}

describe('InkwellDoc', () => {
  it('种子内容：两个对等端各自初始化不会重复', async () => {
    const json = markdownToJSON('# 标题\n\n段落', base)
    const a = newDoc()
    const b = newDoc()
    await Promise.all([a.seed(json, schema), b.seed(json, schema)])
    link(a, b)
    expect(a.fragment.length).toBe(2)
    expect(a.fragment.toString()).toBe(b.fragment.toString())
    // 块 ID 确定
    expect(a.fragment.toString()).toMatch(/id="b_[0-9a-z]{8}"/)
  })

  it('已有内容时不再写种子', async () => {
    const p = memoryPersistence()
    const a = newDoc('p', { persistence: p })
    await a.seed(markdownToJSON('旧', base), schema)
    a.destroy()
    const b = newDoc('p', { persistence: p })
    await b.seed(markdownToJSON('新', base), schema)
    expect(b.fragment.toString()).toContain('旧')
    expect(b.fragment.toString()).not.toContain('新')
  })

  it('IndexedDB 持久化往返', async () => {
    const p = indexedDBPersistence({ name: `t_${Math.random()}` })
    const a = newDoc('idb', { persistence: p })
    const editor = await mount(a)
    await a.whenLoaded
    editor.commands.setContent(markdownToJSON('# 持久化\n\n内容', base))
    await tick(20)
    a.destroy()
    const b = newDoc('idb', { persistence: p })
    await b.whenLoaded
    expect(b.fragment.toString()).toContain('持久化')
  })

  it('编辑器挂载到空文档时不写入占位段落、不触发自动版本', async () => {
    const doc = newDoc('empty', { autoVersion: { interval: 1 } })
    await mount(doc)
    await tick(10)
    expect(doc.fragment.length).toBe(0)
    let dirty = false
    doc.fragment.observeDeep((_e, tr) => {
      if (tr.local) dirty = true
    })
    await tick(10)
    expect(dirty).toBe(false)
  })

  it('本地编辑记录块作者', async () => {
    const doc = newDoc()
    const editor = await mount(doc)
    editor.commands.setContent(markdownToJSON('段落', base))
    await tick()
    const id = editor.state.doc.firstChild!.attrs.id as string
    expect(doc.blockMeta(id)?.createdBy).toBe('u_me')
  })
})

describe('传输与载入', () => {
  it('BroadcastChannel：新标签页连接前的本地修改也会补给已有标签页', async () => {
    const id = `bc_${Math.random()}`
    const a = newDoc(id, { transports: [broadcastChannelTransport()] })
    await a.whenLoaded
    a.fragment.insert(0, [new Y.XmlElement('paragraph')])
    const b = newDoc(id, { transports: [broadcastChannelTransport()] })
    // 连接前的修改
    const text = new Y.XmlText('来自 B')
    const p = new Y.XmlElement('paragraph')
    p.insert(0, [text])
    b.fragment.insert(0, [p])
    await b.whenLoaded
    await tick(50)
    expect(a.fragment.toString()).toBe(b.fragment.toString())
    expect(a.fragment.toString()).toContain('来自 B')
    // 之后依赖它的增量修改也能应用
    text.insert(text.length, '！')
    await tick(50)
    expect(a.fragment.toString()).toContain('来自 B！')
  })

  it('载入前写入的空占位段落在有持久化内容时被去掉', async () => {
    const p = memoryPersistence()
    const a = newDoc('ph', { persistence: p })
    await a.seed(markdownToJSON('已有内容', base), schema)
    a.destroy()
    const b = newDoc('ph', { persistence: p })
    b.fragment.insert(0, [new Y.XmlElement('paragraph')])
    await b.whenLoaded
    expect(b.fragment.length).toBe(1)
    expect(b.fragment.toString()).toContain('已有内容')
  })

  it('内容没变时自动版本不重复、也不改写已有版本', async () => {
    const doc = newDoc()
    await doc.seed(markdownToJSON('内容', base), schema)
    const first = doc.versions.create({ auto: true, label: '初始版本' })!
    expect(doc.versions.create({ auto: true, label: 'Agent 修改前', by: 'a' })).toBeNull()
    expect(doc.versions.list()).toEqual([first])
  })
})

describe('AgentPeer', () => {
  it('apply：写入主文档，作者是 Agent，人的撤销不影响它', async () => {
    const doc = newDoc()
    await doc.whenLoaded
    const editor = await mount(doc)
    editor.commands.setContent(markdownToJSON('人写的', base))
    await tick()
    const agent = joinAgent(doc, { id: 'a_bot', name: '助手' }, env(editor))
    cleanup.unshift(() => agent.leave())
    const first = editor.state.doc.firstChild!.attrs.id as string
    const { ids } = agent.apply([{ op: 'insert', after: first, markdown: 'Agent 写的' }])
    expect(getMarkdown(editor)).toBe('人写的\n\nAgent 写的\n')
    expect(doc.blockMeta(ids[0]![0]!)?.createdBy).toBe('a_bot')
    expect(agent.read()).toContain(`<!-- @${ids[0]![0]} -->`)

    // Agent 写的那段：作者视图的段落归属 Agent 的 clientID
    const walk = authorSegments(doc.fragment, editor.schema)!
    expect(walk.size).toBe(editor.state.doc.content.size)
    const agentSeg = walk.segments.find((s) => s.client === agent.clientID)
    expect(editor.state.doc.textBetween(agentSeg!.from, agentSeg!.to)).toBe('Agent 写的')
    expect(doc.clientInfo(agent.clientID)?.user.kind).toBe('agent')

    // 人在 Agent 之后继续写；撤销只撤自己的，Agent 的段落还在
    editor.commands.insertContentAt(4, '（补充）')
    await tick()
    expect(getMarkdown(editor)).toBe('人写的（补充）\n\nAgent 写的\n')
    editor.commands.undo()
    expect(getMarkdown(editor)).toBe('人写的\n\nAgent 写的\n')
  })

  it('patch 只改动差异，原文其余字符作者不变', async () => {
    const doc = newDoc()
    const editor = await mount(doc)
    editor.commands.setContent(markdownToJSON('今天天气很好', base))
    await tick()
    const agent = joinAgent(doc, { id: 'a_bot', name: '助手' }, env(editor))
    cleanup.unshift(() => agent.leave())
    const id = editor.state.doc.firstChild!.attrs.id as string
    agent.apply([{ op: 'patch', id, find: '很好', replace: '晴朗' }])
    expect(getMarkdown(editor)).toBe('今天天气晴朗\n')
    const segs = authorSegments(doc.fragment, editor.schema)!.segments
    const mine = segs.filter((s) => s.client === doc.ydoc.clientID)
    expect(mine.map((s) => editor.state.doc.textBetween(s.from, s.to)).join('')).toBe('今天天气')
  })

  it('stream：逐步写入，块 ID 稳定，结束后内容完整', async () => {
    const doc = newDoc()
    const editor = await mount(doc)
    editor.commands.setContent(markdownToJSON('开头', base))
    await tick()
    const agent = joinAgent(doc, { id: 'a_bot', name: '助手' }, env(editor))
    cleanup.unshift(() => agent.leave())
    const s = agent.stream({ after: 'end' }, { pace: 4 })
    s.write('第一段文字，')
    s.write('继续写。\n\n- 列表一\n')
    await tick(80)
    const early = s.ids[0]
    expect(early).toBeTruthy()
    s.write('- 列表二\n')
    const ids = await s.end()
    expect(ids[0]).toBe(early)
    expect(getMarkdown(editor)).toBe('开头\n\n第一段文字，继续写。\n\n- 列表一\n- 列表二\n')
    expect(doc.peers().find((p) => p.user.id === 'a_bot')?.typing).toBe(false)
  })

  it('setCursor 发布到主文档 awareness；leave 后下线', async () => {
    const doc = newDoc()
    const editor = await mount(doc)
    editor.commands.setContent(markdownToJSON('段落', base))
    await tick()
    const agent = joinAgent(doc, { id: 'a_bot', name: '助手' }, env(editor))
    agent.setCursor({ block: editor.state.doc.firstChild!.attrs.id as string, offset: 1 })
    const peer = doc.peers().find((p) => p.user.id === 'a_bot')!
    expect(peer.cursor).toBeTruthy()
    const rel = Y.createRelativePositionFromJSON(peer.cursor!.head)
    const abs = Y.createAbsolutePositionFromRelativePosition(rel, doc.ydoc)
    expect(abs?.index).toBe(1)
    agent.leave()
    expect(doc.peers().some((p) => p.user.id === 'a_bot')).toBe(false)
  })
})

describe('版本', () => {
  it('快照、读取旧内容、块级差异', async () => {
    const doc = newDoc()
    const editor = await mount(doc)
    editor.commands.setContent(markdownToJSON('# 标题\n\n第一段\n\n第二段', base))
    await tick()
    const v1 = doc.versions.create({ label: 'v1' })!
    expect(doc.versions.create()).toBeNull()
    const blocks = createBlocks(editor)
    const [h, p1, p2] = (() => {
      const ids: string[] = []
      editor.state.doc.forEach((n) => ids.push(n.attrs.id as string))
      return ids
    })()
    blocks.apply([
      { op: 'patch', id: p1!, find: '第一', replace: '首' },
      { op: 'delete', id: p2! },
      { op: 'insert', after: 'end', markdown: '新段' },
    ])
    const old = doc.versions.content(v1.id, editor.schema)!
    expect(markdownOf(editor).serialize(old)).toBe('# 标题\n\n第一段\n\n第二段\n')
    const changes = diffBlocks(old, editor.state.doc, markdownOf(editor))
    expect(changes.map((c) => [c.id === h ? 'h' : c.id === p1 ? 'p1' : c.id === p2 ? 'p2' : 'new', c.type])).toEqual([
      ['h', 'same'],
      ['p1', 'changed'],
      ['p2', 'removed'],
      ['new', 'added'],
    ])
    expect(doc.versions.list()[0]!.label).toBe('v1')
  })
})
