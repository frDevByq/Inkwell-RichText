import type { Editor } from '@tiptap/core'

export interface CodeLanguage {
  /** lowlight 注册名；'' 表示纯文本 */
  id: string
  name: string
}

/** 主题令牌，写到代码块根节点的 --ink-code-* 变量上；未给的项回落到默认主题（跟随 --ink-* 令牌与亮暗模式） */
export interface CodeThemeVars {
  bg: string
  headerBg: string
  border: string
  text: string
  gutter: string
  comment: string
  keyword: string
  string: string
  number: string
  variable: string
  func: string
  type: string
  attr: string
  meta: string
  addition: string
  deletion: string
}

export interface CodeTheme {
  id: string
  name: string
  vars: Partial<CodeThemeVars>
}

export interface CodeRunContext {
  code: string
  language: string | null
  title: string
  editor: Editor
}

export interface InkCodeBlockOptions {
  /** 「运行代码」由宿主实现；不传则隐藏按钮。返回 Promise 时按钮显示运行中 */
  onRun?: (ctx: CodeRunContext) => void | Promise<unknown>
  /** 增删、重排主题 */
  themes?: (defaults: CodeTheme[]) => CodeTheme[]
  /** 未指定主题的代码块使用的主题 id，默认 'inkwell' */
  defaultTheme?: string
  /** 增删、重排语言下拉项（id 需已在 lowlight 注册，否则只是不高亮） */
  languages?: (defaults: CodeLanguage[]) => CodeLanguage[]
}

export const defaultCodeThemes: CodeTheme[] = [
  { id: 'inkwell', name: 'Inkwell', vars: {} },
  {
    id: 'github-light',
    name: 'GitHub Light',
    vars: {
      bg: '#ffffff', headerBg: '#f6f8fa', border: '#d0d7de80', text: '#1f2328', gutter: '#8c959f',
      comment: '#6e7781', keyword: '#cf222e', string: '#0a3069', number: '#0550ae', variable: '#953800',
      func: '#8250df', type: '#953800', attr: '#0550ae', meta: '#116329', addition: '#116329', deletion: '#82071e',
    },
  },
  {
    id: 'solarized-light',
    name: 'Solarized Light',
    vars: {
      bg: '#fdf6e3', headerBg: '#eee8d5', border: '#e4dcc4', text: '#657b83', gutter: '#93a1a1',
      comment: '#93a1a1', keyword: '#859900', string: '#2aa198', number: '#d33682', variable: '#b58900',
      func: '#268bd2', type: '#cb4b16', attr: '#b58900', meta: '#6c71c4', addition: '#859900', deletion: '#dc322f',
    },
  },
  {
    id: 'one-dark',
    name: 'One Dark',
    vars: {
      bg: '#282c34', headerBg: '#21252b', border: '#ffffff12', text: '#abb2bf', gutter: '#636d83',
      comment: '#7f848e', keyword: '#c678dd', string: '#98c379', number: '#d19a66', variable: '#e06c75',
      func: '#61afef', type: '#e5c07b', attr: '#d19a66', meta: '#56b6c2', addition: '#98c379', deletion: '#e06c75',
    },
  },
  {
    id: 'github-dark',
    name: 'GitHub Dark',
    vars: {
      bg: '#0d1117', headerBg: '#161b22', border: '#ffffff14', text: '#e6edf3', gutter: '#6e7681',
      comment: '#8b949e', keyword: '#ff7b72', string: '#a5d6ff', number: '#79c0ff', variable: '#ffa657',
      func: '#d2a8ff', type: '#ffa657', attr: '#79c0ff', meta: '#7ee787', addition: '#7ee787', deletion: '#ffa198',
    },
  },
]

const names: Record<string, string> = {
  arduino: 'Arduino', bash: 'Bash', c: 'C', cpp: 'C++', csharp: 'C#', css: 'CSS', diff: 'Diff', go: 'Go',
  graphql: 'GraphQL', ini: 'INI / TOML', java: 'Java', javascript: 'JavaScript', json: 'JSON', kotlin: 'Kotlin',
  less: 'Less', lua: 'Lua', makefile: 'Makefile', markdown: 'Markdown', objectivec: 'Objective-C', perl: 'Perl',
  php: 'PHP', python: 'Python', r: 'R', ruby: 'Ruby', rust: 'Rust', scss: 'SCSS', shell: 'Shell', sql: 'SQL',
  swift: 'Swift', typescript: 'TypeScript', vbnet: 'VB.NET', wasm: 'WebAssembly', xml: 'HTML / XML', yaml: 'YAML',
}

/** Markdown 围栏里常见的别名 → lowlight 注册名 */
const aliases: Record<string, string> = {
  js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', sh: 'bash', zsh: 'bash',
  py: 'python', rb: 'ruby', rs: 'rust', html: 'xml', vue: 'xml', svg: 'xml', yml: 'yaml', md: 'markdown',
  'c++': 'cpp', cs: 'csharp', kt: 'kotlin', toml: 'ini', golang: 'go', console: 'shell',
}

const hidden = new Set(['plaintext', 'php-template', 'python-repl'])

export function languagesFrom(registered: string[]): CodeLanguage[] {
  return [
    { id: '', name: 'Plain Text' },
    ...registered
      .filter((id) => !hidden.has(id))
      .map((id) => ({ id, name: names[id] ?? id }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  ]
}

export const canonicalLanguage = (lang: string | null | undefined): string => {
  const l = (lang ?? '').toLowerCase()
  return aliases[l] ?? (l === 'plaintext' || l === 'text' ? '' : l)
}

export const themeStyle = (vars: Partial<CodeThemeVars>): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(vars)) if (v) out[`--ink-code-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`] = v
  return out
}
