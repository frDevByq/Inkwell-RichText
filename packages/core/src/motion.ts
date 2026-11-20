import { scaleSpring, type SpringConfig } from './spring'

export type MotionPreset = 'gentle' | 'soft' | 'snappy' | 'none'
export type TypingStyle = 'rise' | 'fade' | 'blur'

export interface MotionConfig {
  preset?: MotionPreset
  /** 覆盖预设 */
  spring?: Partial<SpringConfig>
  caret?: Partial<{ stiffness: number; damping: number; blink: boolean }>
  typing?: Partial<{
    enabled: boolean
    style: TypingStyle
    /** ms */
    duration: number
    /** 拼音组字镜像层动画 */
    composition: boolean
  }>
  layout?: Partial<{ enabled: boolean }>
  /** 全局倍率，>1 更慢 */
  timeScale?: number
  reducedMotion?: 'system' | 'always' | 'never'
}

export interface ResolvedMotion {
  enabled: boolean
  /** 已按 timeScale 缩放 */
  spring: SpringConfig
  caret: SpringConfig & { blink: boolean }
  typing: { enabled: boolean; style: TypingStyle; duration: number; composition: boolean }
  layout: { enabled: boolean }
  timeScale: number
}

export const motionPresets: Record<Exclude<MotionPreset, 'none'>, SpringConfig> = {
  gentle: { stiffness: 170, damping: 26, mass: 1 },
  soft: { stiffness: 120, damping: 20, mass: 1 },
  snappy: { stiffness: 320, damping: 32, mass: 1 },
}

const caretBase = { stiffness: 600, damping: 44, mass: 1 }

export function resolveMotion(config: MotionConfig = {}, prefersReducedMotion = false): ResolvedMotion {
  const preset = config.preset ?? 'gentle'
  const reduced =
    config.reducedMotion === 'always' || ((config.reducedMotion ?? 'system') === 'system' && prefersReducedMotion)
  const enabled = preset !== 'none' && !reduced
  const timeScale = config.timeScale ?? 1.15
  const base = motionPresets[preset === 'none' ? 'gentle' : preset]
  const spring = scaleSpring({ ...base, ...config.spring }, timeScale)
  const caret = scaleSpring(
    {
      stiffness: config.caret?.stiffness ?? caretBase.stiffness,
      damping: config.caret?.damping ?? caretBase.damping,
      mass: 1,
    },
    timeScale,
  )
  return {
    enabled,
    spring,
    caret: { ...caret, blink: config.caret?.blink ?? true },
    typing: {
      enabled: enabled && (config.typing?.enabled ?? true),
      style: config.typing?.style ?? 'rise',
      duration: Math.round((config.typing?.duration ?? 480) * timeScale),
      composition: config.typing?.composition ?? true,
    },
    layout: { enabled: enabled && (config.layout?.enabled ?? true) },
    timeScale,
  }
}
