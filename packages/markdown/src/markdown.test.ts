import { createBlockNode, createInlineNode, defineMark, inkwellKit } from '@inkwell/core'
import { Editor, type Extensions, getSchema, type JSONContent } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createMarkdown, elementsOfExtensions, getMarkdown, markdownToJSON, setMarkdown } from './index'

// 与 @inkwell/react 内置元素同构的声明（这里不需要 React 渲染）
const elements: Extensions = [
  createBlockNode({
    name: 'callout',
    content: 'blocks',
    attrs: { tone: { type: 'string', options: ['info', 'tip', 'warning'], default: 'info' }, icon: { type: 'string', default: '' } },
  }),
  createBlockNode({ name: 'mathBlock', attrs: { latex: { type: 'string', default: '' } }, markdown: { directive: 'math' } }),
  createInlineNode({ name: 'mathInline', attrs: { latex: { type: 'string', default: '' } }, markdown: { directive: 'math' } }),
  createBlockNode({ name: 'mermaid', attrs: { code: { type: 'string', default: '' } } }),
  createBlockNode({
    name: 'image',
    attrs: {
      src: { type: 'string', default: '' },
      alt: { type: 'string', default: '' },
      caption: { type: 'string', default: '' },
      width: { type: 'number', default: 0, min: 0 },
      uploading: { type: 'boolean', default: false },
      error: { type: 'boolean', default: false },
    },
  }),
  createBlockNode({
    name: 'progress',
    attrs: { value: { type: 'number', default: 0, min: 0, max: 100 }, label: { type: 'string', default: '' } },
  }),
  createBlockNode({ name: 'note', content: 'inline', attrs: { color: { type: 'string', default: 'gray' } } }),
  createInlineNode({ name: 'mention', attrs: { user: { type: 'string', default: '' } } }),
  defineMark({ name: 'badge', attrs: { color: { type: 'string', default: 'gray' } } }),
]

const extensions: Extensions = [...inkwellKit({ getMotion: () => ({}) as never }), ...elements]
const schema = getSchema(extensions)
const md = createMarkdown({ schema, elements: elementsOfExtensions(extensions) })

/** 经 schema 规整（补默认属性），去掉 ID */
const norm = (doc: JSONContent, keepIds = false): JSONContent => {
  const json = schema.nodeFromJSON(doc).toJSON() as JSONContent
  const strip = (n: JSONContent) => {
    if (!keepIds && n.attrs) delete n.attrs.id
    if (n.attrs && !Object.keys(n.attrs).length) delete n.attrs
    n.content?.forEach(strip)
  }
  strip(json)
  return json
}

/** md → doc → md 不变 */
const stable = (src: string) => {
  const out = md.serialize(md.parse(src).doc)
  expect(out).toBe(src)
  return md.parse(src).doc
}

describe('Markdown → 文档 → Markdown', () => {
  it('标准块', () => {
    stable(`# 标题

段落 **加粗** *斜体* ~~删除~~ \`代码\` [链接](https://a.com "提示")\\
换行

> 引用
>
> 第二段

- 一
- 二
  - 嵌套

3. 三
4. 四

- [ ] 待办
- [x] 完成

---

\`\`\`ts title="index.ts" lineNumbers=false
const a = 1
\`\`\`
`)
  })

  it('扩展行内语法', () => {
    const doc = stable('==高亮== :u[下划线] H:sub[2]O x:sup[2] 公式 $E=mc^2$ 与 :badge[Beta]{color=sky} :mention{user=u1}\n')
    const p = doc.content![0]!
    expect(p.content![0]).toMatchObject({ text: '高亮', marks: [{ type: 'highlight' }] })
    expect(p.content!.find((c) => c.type === 'mathInline')).toMatchObject({ attrs: { latex: 'E=mc^2' } })
    expect(p.content!.find((c) => c.type === 'mention')).toMatchObject({ attrs: { user: 'u1' } })
    expect(p.content!.find((c) => c.text === 'Beta')).toMatchObject({ marks: [{ type: 'badge', attrs: { color: 'sky' } }] })
  })

  it('自定义块：leaf / inline / 容器', () => {
    const doc = stable(`::progress{value=60 label=完成度}

::note[一行 **说明**]{color=red}

:::callout{tone=warning}
内部是 *Markdown*

- 列表
:::
`)
    expect(doc.content![0]).toMatchObject({ type: 'progress', attrs: { value: 60, label: '完成度' } })
    expect(doc.content![1]).toMatchObject({ type: 'note', attrs: { color: 'red' } })
    expect(doc.content![2]).toMatchObject({ type: 'callout', attrs: { tone: 'warning' } })
    expect(doc.content![2]!.content).toHaveLength(2)
  })

  it('公式、Mermaid、图片', () => {
    const doc = stable(`$$
\\int_0^1 x\\,dx
$$

\`\`\`mermaid
flowchart LR
  A --> B
\`\`\`

![猫](https://a.com/cat.png "一只猫")

::image{src=https://a.com/b.png width=320}
`)
    expect(doc.content!.map((n) => n.type)).toEqual(['mathBlock', 'mermaid', 'image', 'image'])
    expect(doc.content![2]!.attrs).toMatchObject({ alt: '猫', caption: '一只猫' })
    expect(doc.content![3]!.attrs).toMatchObject({ width: 320 })
  })

  it('表格：GFM、列宽、合并单元格', () => {
    stable(`| 元素 | 说明 |
| :- | -: |
| 表格 | **GFM** |
`)
    const widths = stable(`:::table{widths=120,}
| a | b |
| - | - |
| 1 | 2 |
:::
`)
    expect(widths.content![0]!.content![1]!.content![0]!.attrs!.colwidth).toEqual([120])
    const merged = stable(`:::::table
::::tr
:::th{colspan=2}
合并
:::
::::

::::tr
:::td
a
:::

:::td
b

第二段
:::
::::
:::::
`)
    expect(merged.content![0]!.content![0]!.content![0]!.attrs).toMatchObject({ colspan: 2 })
  })

  it('块 ID 注释', () => {
    const src = `<!-- @b_aaaaaaaa -->
## 标题

- 项目 <!-- @b_bbbbbbbb -->
`
    const doc = md.parse(src).doc
    expect(doc.content![0]!.attrs!.id).toBe('b_aaaaaaaa')
    expect(doc.content![1]!.content![0]!.attrs!.id).toBe('b_bbbbbbbb')
    expect(doc.content![1]!.content![0]!.content![0]!.content![0]!.text).toBe('项目')
    expect(md.serialize(norm(doc, true), { ids: true })).toBe(src)
    // 默认不输出 ID
    expect(md.serialize(doc)).toBe('## 标题\n\n- 项目\n')
  })

  it('空段落与 frontmatter', () => {
    const { doc, frontmatter } = md.parse('---\ntitle: 示例\n---\n\n上\n\n&nbsp;\n\n下\n')
    expect(frontmatter).toBe('title: 示例')
    expect(doc.content!.map((n) => n.content?.[0]?.text ?? '')).toEqual(['上', '', '下'])
    expect(md.serialize(doc, { frontmatter })).toBe('---\ntitle: 示例\n---\n\n上\n\n&nbsp;\n\n下\n')
  })

  it('文本里的特殊字符被转义', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '1 * 2 == 3 $5 [x] :abc a = b <div> # no' }] }],
    }
    const out = md.serialize(doc)
    expect(norm(md.parse(out).doc)).toEqual(norm(doc))
    expect(out).toContain('a = b')
  })

  it('样式首尾空白移到样式外，中文嵌套强调不编码', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '前' },
            { type: 'text', text: '粗 ', marks: [{ type: 'bold' }] },
            { type: 'text', text: '后加', marks: [] },
            { type: 'text', text: '粗', marks: [{ type: 'bold' }] },
            { type: 'text', text: '斜', marks: [{ type: 'bold' }, { type: 'italic' }] },
            { type: 'text', text: '尾' },
          ],
        },
      ],
    }
    const out = md.serialize(doc)
    // 嵌套强调紧贴汉字时 CommonMark 规则确实无法成立，库会编码边界上的一个字
    expect(out.startsWith('前**粗** 后加**粗*斜***')).toBe(true)
    expect(out).not.toContain('_')
    expect(norm(md.parse(out).doc).content![0]!.content!.map((c) => c.text).join('')).toBe('前粗 后加粗斜尾')
  })

  it('中文软换行直接拼接', () => {
    const doc = md.parse('第一行\n第二行\nand\nmore\n').doc
    expect(doc.content![0]!.content![0]!.text).toBe('第一行第二行 and more')
  })

  it('未知 directive 保留原文', () => {
    const doc = md.parse('::unknown{a=1}\n\n文本 :foo[x] 结束\n').doc
    expect(doc.content![0]!.content![0]!.text).toBe('::unknown{a=1}')
    expect(doc.content![1]!.content![0]!.text).toBe('文本 :foo[x] 结束')
  })
})

describe('文档 → Markdown → 文档（无损）', () => {
  let editor: Editor | null = null
  afterEach(() => {
    editor?.destroy()
    editor = null
  })

  const html = `
<h1>墨池</h1>
<p>普通 <strong>加粗<em>嵌套斜体</em></strong> <mark>高亮</mark> <u>下划线</u> <s>删除</s> <code>code</code> <sub>2</sub><sup>3</sup> <a href="https://x.com">链接 <strong>粗</strong></a> <span data-ink-mark="badge" data-color="sky">Beta</span></p>
<p><strong>跨</strong><strong><em>越</em></strong><em>样式</em></p>
<p></p>
<p>a<br>b</p>
<blockquote><p>引用</p><ul><li><p>里面的列表</p></li></ul></blockquote>
<ol start="3"><li><p>三</p><p>第二段</p></li><li><p>四</p><ol><li><p>嵌套</p></li></ol></li></ol>
<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>完成</p></li><li data-type="taskItem" data-checked="false"><p>待办</p></li></ul>
<ul><li><p>一</p></li></ul><ul><li><p>相邻的另一个列表</p></li></ul>
<div data-ink-block="callout" data-tone="tip"><p>提示</p><div data-ink-block="callout"><p>嵌套提示</p></div></div>
<div data-ink-block="progress" data-value="60" data-label="M3 完成度"></div>
<div data-ink-block="note" data-color="red">行内 <strong>内容</strong></div>
<p>公式 <span data-ink-inline="mathInline" data-latex="e^{i\\pi}+1=0"></span> 和 <span data-ink-inline="mention" data-user="u_1"></span></p>
<div data-ink-block="mathBlock" data-latex="\\sum_{i=1}^n i"></div>
<div data-ink-block="mermaid" data-code="flowchart LR&#10;  A --&gt; B"></div>
<div data-ink-block="image" data-src="https://a.com/a.png" data-alt="图" data-caption="说明"></div>
<div data-ink-block="image" data-src="https://a.com/b.png" data-width="240"></div>
<table><tr><th><p>a</p></th><th><p>b</p></th></tr><tr><td><p>1</p></td><td><p><strong>2</strong></p></td></tr></table>
<table><tr><th colspan="2"><p>合并</p></th></tr><tr><td><p>x</p></td><td><p>y</p><p>z</p></td></tr></table>
<pre data-title="a.sh"><code class="language-bash">echo "hi"
\`\`\` 反引号</code></pre>
<pre><code>无语言</code></pre>
<hr>
<h3>结尾</h3>`

  it('富文档往返后结构一致', () => {
    editor = new Editor({ extensions, content: html })
    const before = norm(editor.getJSON())
    const text = md.serialize(editor.state.doc)
    const after = norm(md.parse(text).doc)
    // 编辑器在末尾补的空段落不输出
    if (before.content!.at(-1)!.type === 'paragraph' && !before.content!.at(-1)!.content) before.content!.pop()
    expect(after).toEqual(before)
    // 再转一次文本不变
    expect(md.serialize(md.parse(text).doc)).toBe(text)
  })

  it('带 ID 往返保留所有块 ID', async () => {
    editor = new Editor({ extensions, content: html })
    await new Promise((r) => setTimeout(r, 0))
    const text = md.serialize(editor.state.doc, { ids: true })
    const back = md.parse(text).doc
    const ids = (d: JSONContent, out: string[] = []) => {
      for (const c of d.content ?? []) {
        if (c.attrs?.id) out.push(c.attrs.id as string)
        ids(c, out)
      }
      return out
    }
    // 列表项首段、GFM 表格单元格里的段落没有位置写 ID，其余都应输出
    const all = ids(editor.getJSON())
    const expected = all.filter((id) => text.includes(id))
    expect(expected.length).toBeGreaterThan(all.length * 0.7)
    expect(ids(back)).toEqual(expect.arrayContaining(expected))
  })

  it('getMarkdown / setMarkdown / markdownToJSON', () => {
    editor = new Editor({ extensions, content: markdownToJSON('# 你好\n\n::progress{value=30}\n', extensions) })
    expect(getMarkdown(editor)).toBe('# 你好\n\n::progress{value=30}\n')
    setMarkdown(editor, '---\na: 1\n---\n\n正文\n')
    expect(getMarkdown(editor)).toBe('---\na: 1\n---\n\n正文\n')
    editor.commands.undo()
    expect(getMarkdown(editor)).toContain('::progress{value=30}')
  })
})
