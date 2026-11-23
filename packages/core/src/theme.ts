export interface ThemeTokens {
  paper: string
  ink: string
  ink2: string
  ink3: string
  accent: string
  agent: string
  line: string
  highlight: string
  /** 引用块左侧竖条颜色 */
  quote: string
  /** 引用块字形：'italic' | 'normal' */
  quoteStyle: string
  /** 表格竖向分隔线颜色；transparent 即只保留横线 */
  cellBorder: string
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

/** 内置主题：clear（默认，冷白清爽）/ paper（暖白纸感） */
export type ThemeName = 'clear' | 'paper'

/**
 * `base` 选内置主题；其余顶层字段对亮暗两套都生效，`dark` 里的字段只覆盖暗色
 */
export type ThemeInput = Partial<ThemeTokens> & { base?: ThemeName; dark?: Partial<ThemeTokens> }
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

export const themes: Record<ThemeName, { light: ThemeTokens; dark: ThemeTokens }> = {
  clear: {
    light: {
      ...shared,
      paper: '#FFFFFF',
      ink: '#1D1E22',
      ink2: '#5C6066',
      ink3: '#9A9EA5',
      accent: '#226CAC',
      agent: '#7A5AF8',
      line: 'rgb(15 23 42 / .08)',
      highlight: '#FFF1B8',
      quote: '#96AED1',
      quoteStyle: 'italic',
      cellBorder: 'transparent',
      shadow: '0 8px 28px -10px rgb(15 23 42 / .12), 0 1px 3px rgb(15 23 42 / .05)',
    },
    dark: {
      ...shared,
      paper: '#16181B',
      ink: '#E6E8EB',
      ink2: '#9BA1A9',
      ink3: '#5F656D',
      accent: '#5AA2E6',
      agent: '#A48BFF',
      line: 'rgb(255 255 255 / .08)',
      highlight: '#4A3F14',
      quote: '#3F5F82',
      quoteStyle: 'italic',
      cellBorder: 'transparent',
      shadow: '0 12px 40px -12px rgb(0 0 0 / .5), 0 2px 6px rgb(0 0 0 / .3)',
    },
  },
  paper: {
    light: {
      ...shared,
      paper: '#FAF9F6',
      ink: '#1C1B19',
      ink2: '#6B6862',
      ink3: '#A8A49C',
      accent: '#0B7FC2',
      agent: '#7A5AF8',
      line: 'rgb(0 0 0 / .06)',
      highlight: '#FFF1B8',
      quote: 'rgb(28 27 25 / .14)',
      quoteStyle: 'normal',
      cellBorder: 'rgb(28 27 25 / .11)',
      shadow: '0 12px 40px -12px rgb(20 20 15 / .10), 0 2px 6px rgb(20 20 15 / .04)',
    },
    dark: {
      ...shared,
      paper: '#151618',
      ink: '#E7E6E3',
      ink2: '#9A978F',
      ink3: '#5E5B55',
      accent: '#4DB3F0',
      agent: '#A48BFF',
      line: 'rgb(255 255 255 / .07)',
      highlight: '#4A3F14',
      quote: 'rgb(231 230 227 / .14)',
      quoteStyle: 'normal',
      cellBorder: 'rgb(231 230 227 / .11)',
      shadow: '0 12px 40px -12px rgb(0 0 0 / .5), 0 2px 6px rgb(0 0 0 / .3)',
    },
  },
}

/** 默认主题（clear） */
export const lightTokens: ThemeTokens = themes.clear.light
export const darkTokens: ThemeTokens = themes.clear.dark

export function resolveTheme(input: ThemeInput = {}, scheme: 'light' | 'dark'): ThemeTokens {
  const { base = 'clear', dark, ...rest } = input
  const preset = themes[base]
  return scheme === 'dark' ? { ...preset.dark, ...rest, ...dark } : { ...preset.light, ...rest }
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
