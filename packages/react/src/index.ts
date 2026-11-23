import './styles/content.css'
import { Content } from './Content'
import { Outline } from './block/Outline'
import { Root } from './Root'
import { Presence } from './collab/Presence'
import { Versions } from './collab/Versions'
import { CommentRail } from './collab/CommentRail'
import { KeyboardBar } from './keyboard/KeyboardBar'
import { SelectionMenu } from './menu/SelectionMenu'

export const Inkwell = { Root, Content, Outline, Presence, Versions, CommentRail, SelectionMenu, KeyboardBar }

export { Root as InkwellRoot, type InkwellRootProps, type InkwellHandle } from './Root'
export { type InkInputMode, occludedHeight, resolveInput } from './input'
export { KeyboardBar } from './keyboard/KeyboardBar'
export { SelectionMenu } from './menu/SelectionMenu'
export { defaultSelectionMenuItems } from './menu/selectionItems'
export { Content as InkwellContent, type InkwellContentProps } from './Content'
export { Outline as InkwellOutline, useOutline, type InkwellOutlineProps, type OutlineItem } from './block/Outline'
export { BlockHandle } from './block/BlockHandle'
export { Presence as InkwellPresence, type PresenceProps } from './collab/Presence'
export { Versions as InkwellVersions, type VersionsProps } from './collab/Versions'
export { RemoteCarets } from './collab/RemoteCarets'
export { CommentRail as InkwellCommentRail, Composer as CommentComposer, type CommentRailProps } from './collab/CommentRail'
export { useInkwellDoc, usePeers, useVersions, useBlockMeta, useComments, useDocUsers, timeAgo } from './collab/hooks'
export * from '@inkwell/collab'
export { defaultBlockMenuItems } from './block/items'
export { defineBlock, defineInline, defineMark, Editable, useEditable, type DefineBlockSpec, type DefineInlineSpec, type EditableProps, type ElementRenderProps } from './define'
export * from './elements'
export { SourcePanel, exitNode, selectNode } from './elements/SourcePanel'
export type { HostOptions } from './host'
export { SlashMenu } from './slash/SlashMenu'
export type { InkSlashCommand, SlashMenuState } from './slash/store'
export { ContextMenu } from './menu/ContextMenu'
export { SlidingHighlight, type SlidingHighlightProps } from './menu/SlidingHighlight'
export { defaultContextMenuItems, formatShortcut } from './menu/items'
export type {
  ContextMenuContext,
  ContextMenuState,
  InkContextMenuItem,
  ResolvedMenuItem,
} from './menu/store'
export { CodeBlockView } from './code/CodeBlockView'
export {
  defaultCodeThemes,
  type CodeLanguage,
  type CodeRunContext,
  type CodeTheme,
  type CodeThemeVars,
  type InkCodeBlockOptions,
} from './code/options'
export { Ripple, Pressable, type RippleProps, type PressableProps } from './Ripple'
export {
  useInkwell,
  useInkwellEditor,
  useInkwellMotion,
  useSlashMenu,
  useContextMenu,
  type InkwellComponents,
  type InkwellContextValue,
  type InkwellCollab,
} from './context'
export { defaultSlashCommands } from './slash/commands'
export {
  createMarkdown,
  createBlocks,
  getMarkdown,
  setMarkdown,
  markdownToJSON,
  markdownGuide,
  BlockOpError,
  type BlockOp,
  type CommentRequest,
  type BlocksApi,
  type ApplyResult,
  type ApplyOptions,
  type InkMarkdown,
  type ToMarkdownOptions,
} from '@inkwell/markdown'
export {
  createBlockId,
  directiveAttrs,
  elementManual,
  elementMarkdown,
  findBlock,
  getElements,
  normalizeAttrs,
  type AttrSpec,
  type AttrsSpec,
  type AttrValues,
  type BlockId,
  type ElementMeta,
  filterSlashCommands,
  foldRanges,
  getCodeFolds,
  setCodeFolds,
  toggleCodeFold,
  type InkCodeBlockAttrs,
  lightTokens,
  darkTokens,
  themes,
  motionPresets,
  type ColorScheme,
  type MotionConfig,
  type MotionPreset,
  type ResolvedMotion,
  type SlashContext,
  type ThemeInput,
  type ThemeName,
  type ThemeTokens,
  type TypingStyle,
} from '@inkwell/core'
