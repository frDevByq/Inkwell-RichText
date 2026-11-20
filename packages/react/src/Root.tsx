import {
  type ColorScheme,
  defaultSlashCommands,
  inkwellKit,
  type MotionConfig,
  resolveMotion,
  resolveTheme,
  type ThemeInput,
  themeToCssVars,
} from '@inkwell/core'
import type { Content, Editor, Extensions } from '@tiptap/core'
import { useEditor } from '@tiptap/react'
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
import { type InkwellComponents, InkwellContext, type InkwellContextValue } from './context'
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
  components?: InkwellComponents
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
  components,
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

  const [slash] = useState(() => new SlashStore())

  const editor = useEditor(
    {
      extensions: [
        ...inkwellKit({ getMotion: () => motionRef.current, placeholder }),
        slashExtension(slash, () => commandsRef.current),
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
    () => ({ editor, motion: resolved, slash, components: components ?? {}, root: rootEl }),
    [editor, resolved, slash, components, rootEl],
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
