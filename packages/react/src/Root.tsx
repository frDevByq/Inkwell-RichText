import {
  type ColorScheme,
  elementSlashCommands,
  getElements,
  inkwellKit,
  type MotionConfig,
  resolveMotion,
  resolveTheme,
  type ThemeInput,
  themeToCssVars,
} from '@inkwell/core'
import { type BlocksApi, createBlocks, getMarkdown, markdownToJSON, setMarkdown, type ToMarkdownOptions } from '@inkwell/markdown'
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
import { defaultBlockMenuItems } from './block/items'
import { defaultElements } from './elements'
import { type HostOptions, InkHost } from './host'
import { contextMenuExtension } from './menu/extension'
import { defaultContextMenuItems } from './menu/items'
import { type ContextMenuContext, ContextMenuStore, type InkContextMenuItem } from './menu/store'
import { slashExtension } from './slash/extension'
import { type InkSlashCommand, SlashStore } from './slash/store'

export interface InkwellHandle {
  editor: Editor
  /** Inkwell Markdown 语法说明 + 自定义元素手册，供 Agent 理解 directive 与属性 */
  manual: () => string
  /** 当前文档 → Inkwell Markdown */
  getMarkdown: (options?: ToMarkdownOptions) => string
  /** 用 Markdown 替换整篇文档（进撤销历史） */
  setMarkdown: (markdown: string) => void
  /** 块级读写 API（与 Agent 共用） */
  blocks: BlocksApi
}

export interface InkwellRootProps {
  /** 初始内容：Inkwell Markdown。优先于 defaultContent */
  defaultValue?: string
  /** 初始内容：HTML 或 Tiptap JSON */
  defaultContent?: Content
  theme?: ThemeInput
  colorScheme?: ColorScheme
  motion?: MotionConfig
  /** 追加的 Tiptap 扩展（含 defineBlock / defineInline / defineMark 的结果）；只在创建时读取 */
  extensions?: Extensions
  /** 内置元素（Callout、公式、Mermaid、图片）增删；只在创建时读取 */
  elements?: (defaults: Extensions) => Extensions
  /** 上传文件（图片粘贴、拖入、斜杠插入），返回 URL；不传时内联为 data URL */
  uploadFile?: HostOptions['uploadFile']
  slashCommands?: (defaults: InkSlashCommand[]) => InkSlashCommand[]
  /**
   * 右键菜单项。函数在每次打开时调用，可按上下文增删；传 false 关闭，恢复浏览器原生菜单。
   * 按住 Shift 右键始终显示原生菜单。
   */
  contextMenu?: false | ((defaults: InkContextMenuItem[], ctx: ContextMenuContext) => InkContextMenuItem[])
  /** 块菜单项（拖拽柄单击打开），用法同 contextMenu；ctx.pos 为块的前位置 */
  blockMenu?: false | ((defaults: InkContextMenuItem[], ctx: ContextMenuContext) => InkContextMenuItem[])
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
  defaultValue,
  defaultContent,
  theme,
  colorScheme = 'light',
  motion,
  extensions,
  elements,
  uploadFile,
  slashCommands,
  contextMenu,
  blockMenu,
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

  const commandsRef = useRef<InkSlashCommand[]>([])
  const onUpdateRef = useRef(onUpdate)
  onUpdateRef.current = onUpdate

  const contextMenuRef = useRef(contextMenu)
  contextMenuRef.current = contextMenu
  const blockMenuRef = useRef(blockMenu)
  blockMenuRef.current = blockMenu
  const [getBlockMenu] = useState(() => () => {
    const bm = blockMenuRef.current
    if (bm === false) return null
    return (ctx: ContextMenuContext) => (bm ? bm(defaultBlockMenuItems, ctx) : defaultBlockMenuItems)
  })

  const [slash] = useState(() => new SlashStore())
  const [menu] = useState(() => new ContextMenuStore())

  // 扩展与初始内容只在创建时读取；Markdown 需要先拿到完整扩展列表才能解析
  const [init] = useState(() => {
    const exts: Extensions = [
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
      InkHost,
      ...(elements ? elements(defaultElements) : defaultElements),
      ...(extensions ?? []),
    ]
    return { extensions: exts, content: defaultValue != null ? markdownToJSON(defaultValue, exts) : defaultContent }
  })

  const editor = useEditor(
    {
      extensions: init.extensions,
      content: init.content,
      editable,
      autofocus,
      immediatelyRender: true,
      shouldRerenderOnTransaction: false,
      onUpdate: ({ editor }) => onUpdateRef.current?.(editor),
    },
    [],
  )

  // 内置命令 + 元素声明的 slash，再交给宿主的 slashCommands 增删
  const commands = useMemo(() => {
    const defaults = [...defaultSlashCommands, ...elementSlashCommands<InkSlashCommand['icon']>(getElements(editor))]
    return slashCommands ? slashCommands(defaults) : defaults
  }, [editor, slashCommands])
  commandsRef.current = commands

  ;(editor.storage as unknown as { inkHost: { current: HostOptions } }).inkHost.current = { uploadFile }

  useEffect(() => {
    if (editor.isEditable !== editable) editor.setEditable(editable)
  }, [editor, editable])

  const blocks = useMemo(() => createBlocks(editor), [editor])
  useImperativeHandle(
    ref,
    () => ({
      editor,
      blocks,
      manual: blocks.manual,
      getMarkdown: (options) => getMarkdown(editor, options),
      setMarkdown: (markdown) => setMarkdown(editor, markdown),
    }),
    [editor, blocks],
  )

  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null)
  const ctx = useMemo<InkwellContextValue>(
    () => ({
      editor,
      motion: resolved,
      slash,
      contextMenu: menu,
      blockMenu: getBlockMenu,
      scheme,
      components: components ?? {},
      codeBlock: codeBlock ?? {},
      root: rootEl,
    }),
    [editor, resolved, scheme, slash, menu, getBlockMenu, components, codeBlock, rootEl],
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
