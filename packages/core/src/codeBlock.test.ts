import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TextSelection } from '@tiptap/pm/state'
import { common, createLowlight } from 'lowlight'
import { describe, expect, it } from 'vitest'
import { inkwellKit } from './extensions/kit'
import { resolveMotion } from './motion'
import { codeFoldKey, foldRanges, getCodeFolds, hiddenLines, InkCodeBlock, setCodeFolds, toggleCodeFold } from './extensions/codeBlock'

const sh = ['if [ -f a ]; then', '  echo 1', '  exit 1', 'fi', '', 'x'].join('\n')

describe('foldRanges', () => {
  it('按缩进折叠，末行之后的同级行不折叠', () => {
    expect([...foldRanges(sh)]).toEqual([[0, 2]])
  })
  it('嵌套与尾部空行', () => {
    const t = ['a {', '  b {', '    c', '', '  }', '', '}'].join('\n')
    expect([...foldRanges(t)]).toEqual([
      [0, 4],
      [1, 2],
    ])
  })
  it('hiddenLines', () => {
    expect([...hiddenLines(foldRanges(sh), [0])]).toEqual([1, 2])
    expect(hiddenLines(foldRanges(sh), [3]).size).toBe(0)
  })
})

describe('InkCodeBlock', () => {
  const make = () =>
    new Editor({
      extensions: [StarterKit.configure({ codeBlock: false }), InkCodeBlock.configure({ lowlight: createLowlight(common) })],
      content: `<p>p</p><pre data-title="run.sh"><code class="language-bash">${sh}</code></pre>`,
    })

  it('解析标题、语言、默认属性', () => {
    const e = make()
    const node = e.state.doc.child(1)
    expect(node.attrs).toMatchObject({ title: 'run.sh', language: 'bash', theme: null, lineNumbers: true })
    expect(e.getHTML()).toContain('data-title="run.sh"')
  })

  it('折叠、随编辑映射、光标进入时自动展开', () => {
    const e = make()
    const block = e.state.doc.child(0).nodeSize
    e.view.dispatch(toggleCodeFold(e.state.tr, block + 3))
    expect(getCodeFolds(e.state, block)).toEqual([0])
    expect(codeFoldKey.getState(e.state)!.decorations.find().length).toBe(2)

    // 在块前插入文字，折叠跟随
    e.view.dispatch(e.state.tr.insertText('zz', 1))
    const b2 = block + 2
    expect(getCodeFolds(e.state, b2)).toEqual([0])

    // 光标移进隐藏行 → 展开
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, b2 + 1 + sh.indexOf('echo'))))
    expect(getCodeFolds(e.state, b2)).toEqual([])
  })

  it('不可折叠的行忽略；setCodeFolds 批量设置', () => {
    const e = make()
    const block = e.state.doc.child(0).nodeSize
    e.view.dispatch(toggleCodeFold(e.state.tr, block + 1 + sh.indexOf('fi')))
    expect(getCodeFolds(e.state, block)).toEqual([])
    e.view.dispatch(setCodeFolds(e.state, block, [0, 3]))
    expect(getCodeFolds(e.state, block)).toEqual([0])
    e.view.dispatch(setCodeFolds(e.state, block, []))
    expect(getCodeFolds(e.state, block)).toEqual([])
  })
})

describe('inkwellKit 代码块', () => {
  it('注入 NodeView 时折叠插件只注册一次', () => {
    const e = new Editor({
      extensions: inkwellKit({ getMotion: () => resolveMotion(), codeBlockView: () => ({ dom: document.createElement('div') }) }),
      content: '<pre><code>a</code></pre>',
    })
    expect(e.state.plugins.filter((p) => (p as unknown as { key: string }).key.startsWith('inkCodeFold')).length).toBe(1)
  })
})
