import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { describe, expect, it } from 'vitest'
import { deletedRanges, insertedRanges } from './extensions/typing'
import { resolveMotion } from './motion'
import { defaultSlashCommands, filterSlashCommands } from './slash'
import { scaleSpring, springEasing } from './spring'
import { resolveTheme, themeToCssVars } from './theme'

describe('theme', () => {
  it('顶层覆盖亮暗都生效，dark 只覆盖暗色', () => {
    const input = { accent: '#123456', dark: { paper: '#000000' } }
    expect(resolveTheme(input, 'light').accent).toBe('#123456')
    expect(resolveTheme(input, 'light').paper).toBe('#FFFFFF')
    expect(resolveTheme(input, 'dark').paper).toBe('#000000')
    expect(resolveTheme(input, 'dark').accent).toBe('#123456')
  })
  it('base 切换内置主题，覆盖仍生效', () => {
    expect(resolveTheme({ base: 'paper' }, 'light').paper).toBe('#FAF9F6')
    expect(resolveTheme({ base: 'paper', accent: '#123456' }, 'dark').accent).toBe('#123456')
    expect(themeToCssVars(resolveTheme({ base: 'paper' }, 'light'))).not.toHaveProperty('--ink-base')
  })
  it('生成 CSS 变量', () => {
    const vars = themeToCssVars(resolveTheme({}, 'light'))
    expect(vars['--ink-accent']).toBe('#226CAC')
    expect(vars['--ink-font-size']).toBe('16px')
    expect(vars['--ink-line-height']).toBe('1.75')
    expect(vars['--ink-ink2']).toBe('#5C6066')
    expect(vars['--ink-quote-style']).toBe('italic')
  })
})

describe('motion', () => {
  it('默认 gentle，按 timeScale 缩放弹簧', () => {
    const m = resolveMotion()
    expect(m.enabled).toBe(true)
    expect(m.spring.stiffness).toBeCloseTo(170 / 1.15 ** 2)
    expect(m.spring.damping).toBeCloseTo(26 / 1.15)
  })
  it('none / 减弱动效时全部关闭', () => {
    expect(resolveMotion({ preset: 'none' }).typing.enabled).toBe(false)
    expect(resolveMotion({}, true).layout.enabled).toBe(false)
    expect(resolveMotion({ reducedMotion: 'never' }, true).enabled).toBe(true)
    expect(resolveMotion({ reducedMotion: 'always' }).enabled).toBe(false)
  })
})

describe('spring', () => {
  it('scaleSpring 保持阻尼比', () => {
    const c = { stiffness: 170, damping: 26, mass: 1 }
    const s = scaleSpring(c, 2)
    const zeta = (x: typeof c) => x.damping / (2 * Math.sqrt(x.stiffness * x.mass))
    expect(zeta(s)).toBeCloseTo(zeta(c))
  })
  it('springEasing 生成 linear()，首尾 0 / 1', () => {
    const { easing, duration } = springEasing({ stiffness: 170, damping: 26, mass: 1 })
    expect(easing).toMatch(/^linear\(0, .*, 1\)$/)
    expect(duration).toBeGreaterThan(200)
    expect(duration).toBeLessThan(3000)
  })
})

describe('slash filter', () => {
  const ids = (q: string, recent?: string[]) => filterSlashCommands(defaultSlashCommands, q, recent).map((c) => c.id)
  it('空查询保持顺序，最近使用在前', () => {
    expect(ids('')[0]).toBe('paragraph')
    expect(ids('', ['code'])[0]).toBe('code')
  })
  it('支持中文、拼音首字母、全拼、英文关键词', () => {
    expect(ids('标题')).toEqual(expect.arrayContaining(['h1', 'h2', 'h3']))
    expect(ids('dm')[0]).toBe('code')
    expect(ids('daima')[0]).toBe('code')
    expect(ids('todo')[0]).toBe('task')
    expect(ids('zzzz')).toEqual([])
  })
})

describe('insertedRanges', () => {
  it('返回新插入的区间', () => {
    const editor = new Editor({ extensions: [StarterKit], content: '<p>ab</p>' })
    const tr = editor.state.tr.insertText('X', 2)
    expect(insertedRanges(tr)).toEqual([[2, 3]])
    const tr2 = editor.state.tr.insertText('YZ', 1).insertText('W', 4)
    expect(insertedRanges(tr2)).toEqual([[1, 3], [4, 5]])
    editor.destroy()
  })
})

describe('deletedRanges', () => {
  it('返回同一文本块内删除的内容和新位置，跨块删除忽略', () => {
    const editor = new Editor({ extensions: [StarterKit], content: '<p>abcd</p><p>ef</p>' })
    const tr = editor.state.tr.delete(2, 4)
    const d = deletedRanges(tr)
    expect(d.map((x) => [x.pos, x.content.textBetween(0, x.content.size)])).toEqual([[2, 'bc']])
    // 合并段落：只删了块边界，没有文字
    expect(deletedRanges(editor.state.tr.delete(5, 7))).toEqual([])
    editor.destroy()
  })
})
