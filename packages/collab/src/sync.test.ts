// @vitest-environment node
import { headlessExtensions } from '@inkwell/core'
import { createMarkdown, elementsOfExtensions, markdownToJSON } from '@inkwell/markdown'
import { getSchema } from '@tiptap/core'
import * as Y from 'yjs'
import { afterEach, describe, expect, it } from 'vitest'
import {
  type BaseStore,
  checkout,
  createInkwellDoc,
  diffText,
  type FileAdapter,
  FileConflict,
  findYBlock,
  importFile,
  inkFolderPersistence,
  inkFolderTransport,
  type InkwellDoc,
  memoryInkIO,
  readDocId,
  status,
  sync,
  type WorkingCopy,
} from './index'

const exts = headlessExtensions()
const schema = getSchema(exts)
const env = { schema, markdown: createMarkdown({ schema, elements: elementsOfExtensions(exts) }) }
const agent = { id: 'a_cc', name: 'Claude Code' }
const human = { id: 'u_zs', name: '张三', kind: 'human' as const }

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const c of cleanup.splice(0)) c()
})

function memoryFiles(): FileAdapter & { files: Map<string, string> } {
  const files = new Map<string, string>()
  let n = 0
  const versions = new Map<string, string>()
  return {
    files,
    async read(path) {
      const text = files.get(path)
      return text == null ? null : { text, version: versions.get(path)! }
    },
    async write(path, text, expected) {
      if (expected != null && versions.get(path) !== expected) throw new FileConflict(path)
      files.set(path, text)
      const v = String(++n)
      versions.set(path, v)
      return { version: v }
    },
  }
}

function memoryBase(): BaseStore {
  const m = new Map<string, WorkingCopy>()
  return {
    get: async (p) => m.get(p) ?? null,
    set: async (p, w) => void m.set(p, w),
    delete: async (p) => void m.delete(p),
    list: async () => [...m.keys()],
  }
}

const io = () => ({ file: memoryFiles(), base: memoryBase() })

async function newDoc(md?: string, id = 'doc1'): Promise<InkwellDoc> {
  const doc = createInkwellDoc({ id, autoVersion: false, user: { id: 'u_me', name: '我' } })
  cleanup.push(() => doc.destroy())
  if (md) await doc.seed(markdownToJSON(md, exts), schema)
  return doc
}

/** 编辑文件：在正文里做字符串替换 */
async function edit(f: FileAdapter, path: string, from: string, to: string) {
  const cur = (await f.read(path))!.text
  expect(cur).toContain(from)
  await f.write(path, cur.replace(from, to))
}

const ids = (doc: InkwellDoc) => doc.fragment.toArray().map((e) => (e as Y.XmlElement).getAttribute('id'))

/** 块内每段文字的写入者（clientID → 用户名） */
function charAuthors(doc: InkwellDoc, id: string): [string, string][] {
  const el = findYBlock(doc.fragment, id)!
  const yt = el.toArray()[0] as Y.XmlText
  const out: [string, string][] = []
  let item = (yt as unknown as { _start: Y.Item | null })._start
  while (item) {
    if (!item.deleted && item.content instanceof Y.ContentString) {
      const who = doc.clientInfo(item.id.client)?.user.name ?? 'seed'
      const last = out[out.length - 1]
      if (last && last[1] === who) last[0] += item.content.str
      else out.push([item.content.str, who])
    }
    item = item.right
  }
  return out
}

describe('diffText', () => {
  it('多处修改：中间不变的部分保留', () => {
    const before = '今天天气很好，我们去公园散步，然后回家吃饭。'
    const after = '今天天气不错，我们去公园散步，然后回家做饭。'
    const edits = diffText(before, after)
    expect(edits).toHaveLength(2)
    let s = before
    for (const e of [...edits].reverse()) s = s.slice(0, e.at) + e.ins + s.slice(e.at + e.del)
    expect(s).toBe(after)
  })

  it('不切开代理对', () => {
    const edits = diffText('a😀b', 'a😁b')
    expect(edits).toEqual([{ at: 1, del: 2, ins: '😁' }])
  })
})

describe('checkout / sync', () => {
  it('checkout 写出带 docId 的 Markdown，不含块 ID', async () => {
    const doc = await newDoc('# 标题\n\n第一段\n\n第二段')
    const { file, base } = io()
    await checkout(doc, 'a.md', agent, { file, base }, env)
    const text = file.files.get('a.md')!
    expect(readDocId(text)).toBe('doc1')
    expect(text).toContain('# 标题')
    expect(text).not.toMatch(/b_[0-9a-z]{8}/)
    expect((await base.get('a.md'))!.as).toEqual(agent)
  })

  it('修改块沿用原 ID；块内只有改动的文字记在 Agent 名下', async () => {
    const doc = await newDoc('# 标题\n\n今天天气很好，我们去公园散步，然后回家吃饭。\n\n第二段')
    const before = ids(doc)
    const o = io()
    await checkout(doc, 'a.md', agent, o, env)
    await edit(o.file, 'a.md', '今天天气很好，我们去公园散步，然后回家吃饭。', '今天天气不错，我们去公园散步，然后回家做饭。')
    const r = await sync(doc, 'a.md', o, env)
    expect(r.pushed).toHaveLength(1)
    expect(r.pushed[0]!.type).toBe('changed')
    expect(r.remote).toEqual([])
    expect(r.rewritten).toBe(false)
    expect(ids(doc)).toEqual(before)
    const authors = charAuthors(doc, before[1]!)
    expect(authors).toEqual([
      ['今天天气', 'seed'],
      ['不错', 'Claude Code'],
      ['，我们去公园散步，然后回家', 'seed'],
      ['做', 'Claude Code'],
      ['饭。', 'seed'],
    ])
    // 块 meta 记在 Agent 名下，没改的块不动
    expect(doc.blockMeta(before[1]!)?.updatedBy).toBe('a_cc')
    expect(doc.blockMeta(before[2]!)).toBeNull()
  })

  it('新增、删除、移动', async () => {
    const doc = await newDoc('第一段文字比较长一些\n\n第二段\n\n第三段内容也比较长')
    const [b1, b2, b3] = ids(doc)
    const o = io()
    await checkout(doc, 'a.md', agent, o, env)
    const cur = (await o.file.read('a.md'))!.text
    const body = cur.replace('第一段文字比较长一些\n\n第二段\n\n第三段内容也比较长', '第三段内容也比较长\n\n第一段文字比较长一些\n\n新加的一段')
    await o.file.write('a.md', body)
    const r = await sync(doc, 'a.md', o, env)
    const next = ids(doc)
    expect(next[0]).toBe(b3)
    expect(next[1]).toBe(b1)
    expect(next).not.toContain(b2)
    expect(next[2]).toMatch(/^b_/)
    expect(r.pushed.map((c) => c.type).sort()).toEqual(['added', 'removed'])
  })

  it('同时编辑：两边的修改都保留，远端变化时重写文件', async () => {
    const doc = await newDoc('# 周报\n\n进度一\n\n进度二')
    const [, p1, p2] = ids(doc)
    const a = io()
    const h = { file: memoryFiles(), base: a.base }
    await checkout(doc, 'agent.md', agent, a, env)
    await checkout(doc, 'human.md', human, h, env)
    // 人先改第二块并同步
    await edit(h.file, 'human.md', '进度二', '进度二：完成')
    await sync(doc, 'human.md', h, env)
    // Agent 基于旧基准改第一块
    await edit(a.file, 'agent.md', '进度一', '进度一：进行中')
    const r = await sync(doc, 'agent.md', a, env)
    expect(r.pushed.map((c) => c.id)).toEqual([p1])
    expect(r.remote).toEqual([expect.objectContaining({ id: p2, type: 'changed', by: '张三' })])
    expect(r.overlaps).toEqual([])
    expect(r.rewritten).toBe(true)
    const text = a.file.files.get('agent.md')!
    expect(text).toContain('进度一：进行中')
    expect(text).toContain('进度二：完成')
    // 留了「同步前」版本
    expect(doc.versions.list()[0]?.label).toBe('Claude Code 同步前')
    // 再同步没有变化
    const again = await sync(doc, 'agent.md', a, env)
    expect(again.pushed).toEqual([])
    expect(again.remote).toEqual([])
  })

  it('两边改同一块：报告重叠', async () => {
    const doc = await newDoc('这是一句需要修改的话')
    const a = io()
    const h = { file: memoryFiles(), base: a.base }
    await checkout(doc, 'agent.md', agent, a, env)
    await checkout(doc, 'human.md', human, h, env)
    await edit(h.file, 'human.md', '这是一句需要修改的话', '这是一句被张三修改的话')
    await sync(doc, 'human.md', h, env)
    await edit(a.file, 'agent.md', '这是一句需要修改的话', '这是一句需要修改的话，Agent 补充')
    const r = await sync(doc, 'agent.md', a, env)
    expect(r.overlaps).toHaveLength(1)
    expect(r.overlaps[0]!.merged).toContain('张三')
    expect(r.overlaps[0]!.merged).toContain('Agent 补充')
  })

  it('pull: false 只推送；之后的同步不会撤销远端修改', async () => {
    const doc = await newDoc('甲段落\n\n乙段落')
    const a = io()
    const h = { file: memoryFiles(), base: a.base }
    await checkout(doc, 'agent.md', agent, a, env)
    await checkout(doc, 'human.md', human, h, env)
    await edit(h.file, 'human.md', '乙段落', '乙段落（人改）')
    await sync(doc, 'human.md', h, env)
    await edit(a.file, 'agent.md', '甲段落', '甲段落（Agent 改）')
    const r = await sync(doc, 'agent.md', a, env, { pull: false })
    expect(r.rewritten).toBe(false)
    // Agent 再改一次：基准仍是推送后的分叉，不会把人的修改当成删除
    await edit(a.file, 'agent.md', '甲段落（Agent 改）', '甲段落（Agent 再改）')
    await sync(doc, 'agent.md', a, env)
    const text = a.file.files.get('agent.md')!
    expect(text).toContain('甲段落（Agent 再改）')
    expect(text).toContain('乙段落（人改）')
  })

  it('没有 frontmatter 的文件导入为新文档', async () => {
    const doc = await newDoc(undefined, 'new1')
    const o = io()
    await o.file.write('n.md', '---\ntitle: 笔记\n---\n\n# 新笔记\n\n- 一\n- 二\n')
    const r = await importFile(doc, 'n.md', agent, o, env)
    expect(r.imported).toBe(true)
    const text = o.file.files.get('n.md')!
    expect(readDocId(text)).toBe('new1')
    expect(text).toContain('title: 笔记')
    expect(text).toContain('- 二')
    expect(ids(doc).every((i) => /^b_/.test(i ?? ''))).toBe(true)
  })

  it('status：本地与远端是否有变化', async () => {
    const doc = await newDoc('一\n\n二')
    const a = io()
    const h = { file: memoryFiles(), base: a.base }
    await checkout(doc, 'agent.md', agent, a, env)
    await checkout(doc, 'human.md', human, h, env)
    expect(await status(doc, 'agent.md', a, env)).toMatchObject({ local: false, remote: false })
    await edit(h.file, 'human.md', '二', '二改')
    await sync(doc, 'human.md', h, env)
    await edit(a.file, 'agent.md', '一', '一改')
    expect(await status(doc, 'agent.md', a, env)).toMatchObject({ local: true, remote: true })
  })

  it('文档里有不认识的元素时拒绝同步', async () => {
    const doc = await newDoc('段落')
    doc.ydoc.transact(() => doc.fragment.insert(1, [new Y.XmlElement('progress')]))
    const o = io()
    await expect(checkout(doc, 'a.md', agent, o, env)).rejects.toThrow(/progress/)
  })
})

describe('.ink 日志', () => {
  it('持久化：各写入方追加自己的文件，载入时合并', async () => {
    const ink = memoryInkIO()
    const p1 = inkFolderPersistence({ io: ink, writer: 'cli' })
    const d1 = createInkwellDoc({ id: 'x', persistence: p1, autoVersion: false })
    await d1.seed(markdownToJSON('来自命令行', exts), schema)
    await p1.flush()
    d1.destroy()
    expect([...ink.files.keys()]).toEqual(['.inkwell/docs/x/cli.ink'])

    const p2 = inkFolderPersistence({ io: ink, writer: 'other' })
    const d2 = createInkwellDoc({ id: 'x', persistence: p2, autoVersion: false })
    cleanup.push(() => d2.destroy())
    await d2.whenLoaded
    expect(d2.fragment.toString()).toContain('来自命令行')
    // 同一个适配器再载入一次（另一个文档实例）也要拿到全部内容
    const d3 = createInkwellDoc({ id: 'x', persistence: p2, autoVersion: false })
    cleanup.push(() => d3.destroy())
    await d3.whenLoaded
    expect(d3.fragment.toString()).toContain('来自命令行')
  })

  it('传输：轮询别人的日志，本地修改批量追加', async () => {
    const ink = memoryInkIO()
    const a = createInkwellDoc({ id: 'y', autoVersion: false, transports: [inkFolderTransport({ io: ink, writer: 'a', poll: 20, idle: 10 })] })
    const b = createInkwellDoc({ id: 'y', autoVersion: false, transports: [inkFolderTransport({ io: ink, writer: 'b', poll: 20, idle: 10 })] })
    cleanup.push(() => a.destroy(), () => b.destroy())
    await a.seed(markdownToJSON('A 写的', exts), schema)
    await new Promise((r) => setTimeout(r, 150))
    expect(b.fragment.toString()).toContain('A 写的')
    expect(ink.files.has('.inkwell/docs/y/a.ink')).toBe(true)
  })
})
