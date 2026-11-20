export interface ThemeTokens {
  paper: string
  ink: string
  ink2: string
  ink3: string
  accent: string
  agent: string
  line: string
  highlight: string
  fontBody: string
  fontMono: string
  /** px */
  fontSize: number
  lineHeight: number
  /** 正文列宽，px */
  measure: number
  /** px */
  radius: number
  shadow: string
}

/** 顶层字段对亮暗两套都生效，`dark` 里的字段只覆盖暗色 */
export type ThemeInput = Partial<ThemeTokens> & { dark?: Partial<ThemeTokens> }
export type ColorScheme = 'light' | 'dark' | 'system'

const shared = {
  fontBody:
    'Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  fontMono: '"JetBrains Mono", "SF Mono", Menlo, Consolas, monospace',
  fontSize: 16,
  lineHeight: 1.75,
  measure: 720,
  radius: 8,
} satisfies Partial<ThemeTokens>

export const lightTokens: ThemeTokens = {
  ...shared,
  paper: '#FAF9F6',
  ink: '#1C1B19',
  ink2: '#6B6862',
  ink3: '#A8A49C',
  accent: '#0B7FC2',
  agent: '#7A5AF8',
  line: 'rgb(0 0 0 / .06)',
  highlight: '#FFF1B8',
  shadow: '0 12px 40px -12px rgb(20 20 15 / .10), 0 2px 6px rgb(20 20 15 / .04)',
}

export const darkTokens: ThemeTokens = {
  ...shared,
  paper: '#151618',
  ink: '#E7E6E3',
  ink2: '#9A978F',
  ink3: '#5E5B55',
  accent: '#4DB3F0',
  agent: '#A48BFF',
  line: 'rgb(255 255 255 / .07)',
  highlight: '#4A3F14',
  shadow: '0 12px 40px -12px rgb(0 0 0 / .5), 0 2px 6px rgb(0 0 0 / .3)',
}

export function resolveTheme(input: ThemeInput = {}, scheme: 'light' | 'dark'): ThemeTokens {
  const { dark, ...base } = input
  return scheme === 'dark' ? { ...darkTokens, ...base, ...dark } : { ...lightTokens, ...base }
}

const px = new Set<keyof ThemeTokens>(['fontSize', 'measure', 'radius'])

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)

/** paper → --ink-paper，fontBody → --ink-font-body */
export function themeToCssVars(tokens: ThemeTokens): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of Object.keys(tokens) as (keyof ThemeTokens)[]) {
    const v = tokens[k]
    out[`--ink-${kebab(k)}`] = typeof v === 'number' && px.has(k) ? `${v}px` : String(v)
  }
  return out
}
