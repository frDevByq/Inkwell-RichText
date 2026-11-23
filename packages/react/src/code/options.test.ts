import { describe, expect, it } from 'vitest'
import { canonicalLanguage, defaultCodeThemes, languagesFrom, themeStyle } from './options'

describe('code options', () => {
  it('语言列表：纯文本置顶，隐藏内部语言，按名称排序', () => {
    const ls = languagesFrom(['typescript', 'bash', 'plaintext', 'python-repl', 'cpp'])
    expect(ls.map((l) => l.id)).toEqual(['', 'bash', 'cpp', 'typescript'])
    expect(ls[2]!.name).toBe('C++')
  })
  it('别名归一', () => {
    expect(canonicalLanguage('TS')).toBe('typescript')
    expect(canonicalLanguage('sh')).toBe('bash')
    expect(canonicalLanguage('text')).toBe('')
    expect(canonicalLanguage(null)).toBe('')
    expect(canonicalLanguage('go')).toBe('go')
  })
  it('主题令牌 → CSS 变量', () => {
    expect(themeStyle({ headerBg: '#fff', keyword: 'red' })).toEqual({
      '--ink-code-header-bg': '#fff',
      '--ink-code-keyword': 'red',
    })
    expect(defaultCodeThemes[0]!.id).toBe('inkwell')
  })
})
