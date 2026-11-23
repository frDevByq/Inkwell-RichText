import {
  type ColorScheme,
  inkwellKit,
  type MotionConfig,
  resolveMotion,
  resolveTheme,
  type ThemeInput,
  themeToCssVars,
} from '@inkwell/core'
import { defaultSlashCommands } from './slash/commands'
import type { Content, Editor, Extensions } from '@tiptap/core'
import { ReactNodeViewRenderer, useEditor } from '@tiptap/react'
import {
  type CSSProperties,
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { CodeBlockView } from './code/CodeBlockView'
import type { InkCodeBlockOptions } from './code/options'
import { type InkwellComponents, InkwellContext, type InkwellContextValue } from './context'
import { contextMenuExtension } from './menu/extension'
import { defaultContextMenuItems } from './menu/items'
import { type ContextMenuContext, ContextMenuStore, type InkContextMenuItem } from './menu/store'
import { slashExtension } from './slash/extension'
import { type InkSlashCommand, SlashStore } from './slash/store'

export interface InkwellHandle {
  editor: Editor
}

export interface InkwellRootProps {
  /** 初始内容（HTML 或 Tiptap JSON）。Markdown 的 defaultValue 在 M3 提供 */
  defaultContent?: Content
  theme?: ThemeInput
  colorScheme?: ColorScheme
  motion?: MotionConfig
  /** 追加的 Tiptap 扩展；只在创建时读取 */
  extensions?: Extensions
  slashCommands?: (defaults: InkSlashCommand[]) => InkSlashCommand[]
  /**
   * 右键菜单项。函数在每次打开时调用，可按上下文增删；传 false 关闭，恢复浏览器原生菜单。
   * 按住 Shift 右键始终显示原生菜单。
   */
  contextMenu?: false | ((defaults: InkContextMenuItem[], ctx: ContextMenuContext) => InkContextMenuItem[])
  components?: InkwellComponents
  /** 代码块：运行回调、主题、语言列表。只读态跟随 editable */
  codeBlock?: InkCodeBlockOptions
  placeholder?: string
  editable?: boolean
  autofocus?: boolean | 'start' | 'end'
  onUpdate?: (editor: Editor) => void
  className?: string
  style?: CSSProperties
  children?: ReactNode
  ref?: Ref<InkwellHandle>
}

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query)
      mq.addEventListener('change', cb)
      return () => mq.removeEventListener('change', cb)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

export function Root({
  defaultContent,
  theme,
  colorScheme = 'light',
  motion,
  extensions,
  slashCommands,
  contextMenu,
  components,
  codeBlock,
  placeholder,
  editable = true,
  autofocus = false,
  onUpdate,
  className,
  style,
  children,
  ref,
}: InkwellRootProps) {
  const prefersDark = useMedia('(prefers-color-scheme: dark)')
  const prefersReduced = useMedia('(prefers-reduced-motion: reduce)')
  const scheme = colorScheme === 'system' ? (prefersDark ? 'dark' : 'light') : colorScheme
  const vars = useMemo(() => themeToCssVars(resolveTheme(theme, scheme)), [theme, scheme])

  const motionKey = JSON.stringify(motion ?? {})
  const resolved = useMemo(() => resolveMotion(motion, prefersReduced), [motionKey, prefersReduced])
  const motionRef = useRef(resolved)
  motionRef.current = resolved

  const commands = useMemo(
    () => (slashCommands ? slashCommands(defaultSlashCommands) : defaultSlashCommands),
    [slashCommands],
  )
  const commandsRef = useRef(commands)
  commandsRef.current = commands
  const onUpdateRef = useRef(onUpdate)
  onUpdateRef.current = onUpdate

  const contextMenuRef = useRef(contextMenu)
  contextMenuRef.current = contextMenu

  const [slash] = useState(() => new SlashStore())
  const [menu] = useState(() => new ContextMenuStore())

  const editor = useEditor(
    {
      extensions: [
        ...inkwellKit({
          getMotion: () => motionRef.current,
          placeholder,
          codeBlockView: ReactNodeViewRenderer(CodeBlockView),
        }),
        slashExtension(slash, () => commandsRef.current),
        contextMenuExtension(menu, () => {
          const cm = contextMenuRef.current
          if (cm === false) return null
          return (ctx) => (cm ? cm(defaultContextMenuItems, ctx) : defaultContextMenuItems)
        }),
        ...(extensions ?? []),
      ],
      content: defaultContent,
      editable,
      autofocus,
      immediatelyRender: true,
      shouldRerenderOnTransaction: false,
      onUpdate: ({ editor }) => onUpdateRef.current?.(editor),
    },
    [],
  )

  useEffect(() => {
    if (editor.isEditable !== editable) editor.setEditable(editable)
  }, [editor, editable])

  useImperativeHandle(ref, () => ({ editor }), [editor])

  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null)
  const ctx = useMemo<InkwellContextValue>(
    () => ({
      editor,
      motion: resolved,
      slash,
      contextMenu: menu,
      components: components ?? {},
      codeBlock: codeBlock ?? {},
      root: rootEl,
    }),
    [editor, resolved, slash, menu, components, codeBlock, rootEl],
  )

  return (
    <InkwellContext value={ctx}>
      <div
        ref={setRootEl}
        className={className ? `ink-root ${className}` : 'ink-root'}
        data-ink-scheme={scheme}
        data-ink-motion={resolved.enabled ? 'on' : 'off'}
        style={{ ...vars, ...style } as CSSProperties}
      >
        {children}
      </div>
    </InkwellContext>
  )
}
