import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createBlockNode,
  defineMark,
  directiveAttrs,
  elementManual,
  elementMarkdown,
  elementSlashCommands,
  getElements,
  normalizeAttrs,
} from './define'
import { BlockIdExtension, findBlock } from './extensions/blockId'

const flush = () => new Promise((r) => setTimeout(r, 0))
const ids = (e: Editor) => {
  const out: (string | null)[] = []
  e.state.doc.forEach((n) => out.push(n.attrs.id as string | null))
  return out
}

let editor: Editor | null = null
afterEach(() => {
  editor?.destroy()
  editor = null
})

describe('BlockIdExtension', () => {
  it('初始内容补 ID，拆分出的新块拿到新 ID', async () => {
    editor = new Editor({ extensions: [StarterKit, BlockIdExtension], content: '<p>ab</p><h2>c</h2>' })
    await flush()
    const [a, b] = ids(editor)
    expect(a).toMatch(/^b_[0-9a-z]{8}$/)
    expect(b).toMatch(/^b_/)
    editor.chain().setTextSelection(2).splitBlock().run()
    // StarterKit 的 TrailingNode 会在末尾标题后补一个空段落
    const next = ids(editor)
    expect(next[0]).toBe(a)
    expect(next[2]).toBe(b)
    expect(next.every(Boolean)).toBe(true)
    expect(new Set(next).size).toBe(next.length)
  })

  it('解析 HTML 中已有的 ID；重复 ID 只保留第一个', async () => {
    editor = new Editor({
      extensions: [StarterKit, BlockIdExtension],
      content: '<p data-id="b_keep">x</p><p data-id="b_keep">y</p>',
    })
    await flush()
    const [a, b] = ids(editor)
    expect(a).toBe('b_keep')
    expect(b).not.toBe('b_keep')
    expect(findBlock(editor.state.doc, 'b_keep')?.node.textContent).toBe('x')
  })

  it('段落转标题保留 ID', async () => {
    editor = new Editor({ extensions: [StarterKit, BlockIdExtension], content: '<p>x</p>' })
    await flush()
    const [a] = ids(editor)
    editor.chain().setTextSelection(1).setHeading({ level: 2 }).run()
    expect(editor.state.doc.firstChild?.type.name).toBe('heading')
    expect(ids(editor)[0]).toBe(a)
  })
})

const Progress = createBlockNode({
  name: 'progress',
  attrs: {
    value: { type: 'number', default: 0, min: 0, max: 100 },
    label: { type: 'string', default: '' },
  },
  slash: { title: '进度条', keywords: ['jindu'] },
  inputRule: { find: /^\[(\d{1,3})%\]\s$/, attrs: (m) => ({ value: +m[1]! }) },
  agent: { description: '进度条' },
})
const Badge = defineMark({ name: 'badge', attrs: { color: { type: 'string', options: ['sky', 'gray'] } } })

describe('define*', () => {
  it('normalizeAttrs：类型转换、夹取、枚举', () => {
    const spec = Progress.storage
    expect(spec).toBeDefined()
    const a = { value: { type: 'number', min: 0, max: 100 }, tone: { type: 'string', options: ['a', 'b'] } } as const
    expect(normalizeAttrs(a, { value: '140', tone: 'c', x: 1 })).toEqual({ value: 100, tone: 'a' })
  })

  it('directive 只输出非默认属性，必要时加引号', () => {
    const a = { value: { type: 'number', default: 0 }, label: { type: 'string', default: '' } } as const
    expect(directiveAttrs(a, { value: 0, label: '' })).toBe('')
    expect(directiveAttrs(a, { value: 60, label: '完成 度' })).toBe('{value=60 label="完成 度"}')
  })

  it('HTML 往返、输入规则、斜杠命令、手册', () => {
    editor = new Editor({ extensions: [StarterKit, Progress, Badge, BlockIdExtension], content: '<p></p>' })
    const els = getElements(editor)
    expect(els.map((e) => e.name)).toEqual(['progress', 'badge'])

    editor.commands.setContent('<div data-ink-block="progress" data-value="60" data-label="完成度"></div>')
    const node = editor.state.doc.firstChild!
    expect(node.type.name).toBe('progress')
    expect(node.attrs).toMatchObject({ value: 60, label: '完成度' })
    expect(editor.getHTML()).toContain('data-value="60"')
    expect(elementMarkdown(els[0]!, node.attrs)).toBe('::progress{value=60 label="完成度"}')

    const cmds = elementSlashCommands(els)
    expect(cmds.map((c) => c.id)).toEqual(['el:progress'])
    editor.commands.setContent('<p>/</p>')
    cmds[0]!.run({ editor, range: { from: 1, to: 2 } })
    expect(editor.state.doc.firstChild?.type.name).toBe('progress')

    expect(elementManual(els)).toContain('`value`：number，0–100，默认 0')
    expect(elementManual(els)).toContain('::progress')
  })

  it('mark 渲染为带 data 属性的 span', () => {
    editor = new Editor({ extensions: [StarterKit, Badge], content: '<p><span data-ink-mark="badge" data-color="gray">Beta</span></p>' })
    expect(editor.getHTML()).toContain('class="ink-mark-badge"')
    expect(editor.getHTML()).toContain('data-color="gray"')
  })
})
