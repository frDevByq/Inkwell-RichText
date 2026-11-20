import './styles/content.css'
import { Content } from './Content'
import { Root } from './Root'

export const Inkwell = { Root, Content }

export { Root as InkwellRoot, type InkwellRootProps, type InkwellHandle } from './Root'
export { Content as InkwellContent, type InkwellContentProps } from './Content'
export type { CaretShape } from './Caret'
export { SlashMenu } from './slash/SlashMenu'
export type { InkSlashCommand, SlashMenuState } from './slash/store'
export { Ripple, Pressable, type RippleProps, type PressableProps } from './Ripple'
export {
  useInkwell,
  useInkwellEditor,
  useInkwellMotion,
  useSlashMenu,
  type InkwellComponents,
  type InkwellContextValue,
} from './context'
export {
  defaultSlashCommands,
  filterSlashCommands,
  lightTokens,
  darkTokens,
  motionPresets,
  type ColorScheme,
  type MotionConfig,
  type MotionPreset,
  type ResolvedMotion,
  type SlashContext,
  type ThemeInput,
  type ThemeTokens,
  type TypingStyle,
} from '@inkwell/core'
