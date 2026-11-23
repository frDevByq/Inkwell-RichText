import { elementManual, elementSlashCommands, getElements } from '@inkwell/core'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { describe, expect, it } from 'vitest'
import { defaultElements } from './index'
import { renderMath } from './Math'

describe('内置元素', () => {
  it('注册为元素并生成斜杠命令、手册', () => {
    const editor = new Editor({ extensions: [StarterKit, ...defaultElements] })
    const els = getElements(editor)
    expect(els.map((e) => e.name)).toEqual(['callout', 'mathBlock', 'mathInline', 'mermaid', 'image'])
    expect(elementSlashCommands(els).map((c) => c.title)).toEqual(['提示框', '公式', '行内公式', 'Mermaid 图表', '图片'])
    expect(elementManual(els)).toContain(':::callout')
    editor.commands.setContent('<div data-ink-block="callout" data-tone="warning"><p>x</p></div>')
    expect(editor.state.doc.firstChild?.attrs.tone).toBe('warning')
    editor.commands.setContent('<div data-ink-block="callout" data-tone="bogus"><p>x</p></div>')
    expect(editor.state.doc.firstChild?.attrs.tone).toBe('info')
    editor.destroy()
  })

  it('行内公式输入规则：$x^2$ 转换，$5 和 $6 不转换', () => {
    const editor = new Editor({ extensions: [StarterKit, ...defaultElements], content: '<p></p>' })
    const type = (text: string) => {
      for (const ch of text) {
        const { from, to } = editor.state.selection
        const handled = editor.view.someProp('handleTextInput', (f) => f(editor.view, from, to, ch, () => editor.state.tr.insertText(ch, from, to)))
        if (!handled) editor.view.dispatch(editor.state.tr.insertText(ch, from, to))
      }
    }
    editor.commands.focus('end')
    type('a $x^2$')
    const p = editor.state.doc.firstChild!
    expect(p.lastChild?.type.name).toBe('mathInline')
    expect(p.lastChild?.attrs.latex).toBe('x^2')
    editor.commands.setContent('<p></p>')
    editor.commands.focus('end')
    type('$5 和 $6')
    expect(editor.state.doc.textContent).toBe('$5 和 $6')
    editor.destroy()
  })

  it('renderMath 输出 MathML，语法错误返回提示', () => {
    expect(renderMath('x^2', false).html).toContain('<math')
    expect(renderMath('\\frac{', true).error).toBeTruthy()
  })
})
