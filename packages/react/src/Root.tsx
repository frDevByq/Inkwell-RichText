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
import {
  type AgentPeer,
  commentsToMarkdown,
  createAnchor,
  diffBlocks,
  InkCollab,
  type InkUser,
  type InkwellDoc,
  joinAgent,
  type MentionEvent,
} from '@inkwell/collab'
import {
  type BlocksApi,
  createBlocks,
  getMarkdown,
  markdownOf,
  markdownToJSON,
  setMarkdown,
  type ToMarkdownOptions,
} from '@inkwell/markdown'
import { defaultSlashCommands } from './slash/commands'
import { type Content, type Editor, type Extensions, generateJSON, getSchema, type JSONContent } from '@tiptap/core'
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
import { type InkwellCollab, type InkwellComponents, InkwellContext, type InkwellContextValue } from './context'
import { defaultBlockMenuItems } from './block/items'
import { defaultElements } from './elements'
import { type HostOptions, InkHost } from './host'
import { type InkInputMode, resolveInput } from './input'
import { contextMenuExtension } from './menu/extension'
import { defaultContextMenuItems } from './menu/items'
import { defaultSelectionMenuItems } from './menu/selectionItems'
import { type ContextMenuContext, ContextMenuStore, type InkContextMenuItem } from './menu/store'
import { slashExtension } from './slash/extension'
import { type InkSlashCommand, SlashStore } from './slash/store'

export interface InkwellHandle {
  editor: Editor
  /** Inkwell Markdown 语法说明 + 自定义元素手册，供 Agent 理解 directive 与属性 */
  manual: () => string
  /** 当前文档 → Inkwell Markdown；comments: true 时文末附带评论（`::::comments`，导入时忽略） */
  getMarkdown: (options?: ToMarkdownOptions & { comments?: boolean | { resolved?: boolean } }) => string
  /** 用 Markdown 替换整篇文档（进撤销历史） */
  setMarkdown: (markdown: string) => void
  /** 块级读写 API（与 Agent 共用） */
  blocks: BlocksApi
  /** 协作文档（传了 doc 时） */
  doc: InkwellDoc | null
  /** 进程内 Agent：加入文档成为一个独立的对等端（需要 doc） */
  agents: { join(user: InkUser): AgentPeer }
  /** 版本：恢复与差异（需要 doc）；列表、创建见 doc.versions */
  versions: Pick<InkwellCollab, 'restoreVersion' | 'diffVersion'> | null
}

export interface InkwellRootProps {
  /**
   * 协作文档（createInkwellDoc）。传入后内容存在 Y 文档里：持久化、多标签页、Agent、版本都基于它，
   * defaultValue / defaultContent 只在文档为空时作为初始内容写入一次。只在创建时读取。
   */
  doc?: InkwellDoc
  /** 当前用户（协作模式下的作者身份、光标颜色） */
  user?: InkUser
  /** 作者视图：片段按作者身份色加淡底，悬停显示作者与时间（需要 doc） */
  authorView?: boolean
  /**
   * 评论里有人被 @（需要 doc）：只对本机发出的消息触发（含进程内 Agent），每条消息一次。
   * 进程内 Agent 也可以用 agent.onMention 只听 @ 自己的。
   */
  onMention?: (e: MentionEvent) => void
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
  /**
   * 选区浮动菜单项（选中文字后出现的图标条）。函数在每次显示时调用；传 false 关闭。
   * 只读时只保留不修改内容的项（如评论）。
   */
  selectionMenu?: false | ((defaults: InkContextMenuItem[], ctx: ContextMenuContext) => InkContextMenuItem[])
  /**
   * 输入模式：auto 按 `(pointer: coarse)` 判断。触屏模式下不渲染自定义光标 / 选区（保留原生选区与输入法），
   * 右键菜单交给系统，块拖拽柄跟随选区所在块显示，并提供键盘上方工具栏（KeyboardBar）。
   */
  input?: InkInputMode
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
  doc: docProp,
  user,
  authorView = false,
  onMention,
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
  selectionMenu,
  input = 'auto',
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
  const coarse = useMedia('(pointer: coarse)')
  const touch = resolveInput(input, coarse)
  const touchRef = useRef(touch)
  touchRef.current = touch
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
  const selectionMenuRef = useRef(selectionMenu)
  selectionMenuRef.current = selectionMenu
  const [getSelectionMenu] = useState(() => () => {
    const sm = selectionMenuRef.current
    if (sm === false) return null
    return (ctx: ContextMenuContext) => (sm ? sm(defaultSelectionMenuItems, ctx) : defaultSelectionMenuItems)
  })

  const [slash] = useState(() => new SlashStore())
  const [menu] = useState(() => new ContextMenuStore())

  const [doc] = useState(() => docProp ?? null)

  // 扩展与初始内容只在创建时读取；Markdown 需要先拿到完整扩展列表才能解析
  const [init] = useState(() => {
    const exts: Extensions = [
      ...inkwellKit({
        getMotion: () => motionRef.current,
        placeholder,
        codeBlockView: ReactNodeViewRenderer(CodeBlockView),
        history: !doc,
      }),
      ...(doc ? [InkCollab.configure({ doc, getMotion: () => motionRef.current })] : []),
      slashExtension(slash, () => commandsRef.current),
      contextMenuExtension(
        menu,
        () => {
          const cm = contextMenuRef.current
          if (cm === false) return null
          return (ctx) => (cm ? cm(defaultContextMenuItems, ctx) : defaultContextMenuItems)
        },
        () => touchRef.current,
      ),
      InkHost,
      ...(elements ? elements(defaultElements) : defaultElements),
      ...(extensions ?? []),
    ]
    const content = defaultValue != null ? markdownToJSON(defaultValue, exts) : defaultContent
    if (doc) {
      // 协作模式：初始内容写进 Y 文档（文档为空时），编辑器内容由 Y 同步而来
      const json: JSONContent | null =
        content == null ? null : typeof content === 'string' ? generateJSON(content, exts) : Array.isArray(content) ? { type: 'doc', content } : content
      if (json) void doc.seed(json, getSchema(exts))
      return { extensions: exts, content: undefined }
    }
    return { extensions: exts, content }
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

  const userKey = JSON.stringify(user ?? null)
  useEffect(() => {
    if (doc && user) doc.setUser(user)
  }, [doc, userKey])

  useEffect(() => {
    if (doc) editor.commands.setAuthorView(authorView)
  }, [doc, editor, authorView])

  const onMentionRef = useRef(onMention)
  onMentionRef.current = onMention
  useEffect(() => doc?.comments.onMention((e) => onMentionRef.current?.(e)), [doc])

  const collab = useMemo<InkwellCollab | null>(() => {
    if (!doc) return null
    return {
      doc,
      restoreVersion(id) {
        const node = doc.versions.content(id, editor.schema)
        if (!node) throw new Error(`找不到版本 ${id}`)
        doc.versions.create({ auto: true, label: '恢复前' })
        const { tr } = editor.state
        tr.replaceWith(0, tr.doc.content.size, node.content.size ? node.content : editor.schema.nodes.paragraph!.create())
        editor.view.dispatch(tr)
      },
      diffVersion(id) {
        const node = doc.versions.content(id, editor.schema)
        return node ? diffBlocks(node, editor.state.doc, markdownOf(editor)) : []
      },
    }
  }, [doc, editor])

  const blocks = useMemo(
    () =>
      createBlocks(
        editor,
        doc
          ? {
              comment(requests) {
                for (const r of requests) {
                  const anchor = createAnchor(doc.fragment, editor.state.doc, r.from, r.to)
                  if (!anchor) throw new Error('无法定位评论位置')
                  doc.comments.create({ id: r.id, anchor, body: r.body })
                }
              },
            }
          : {},
      ),
    [editor, doc],
  )
  useImperativeHandle(
    ref,
    () => ({
      editor,
      blocks,
      manual: blocks.manual,
      getMarkdown: ({ comments, ...options } = {}) => {
        const md = getMarkdown(editor, options)
        if (!comments || !doc) return md
        const extra = commentsToMarkdown(doc.comments.list(), (id) => doc.getUser(id)?.name ?? id, comments === true ? {} : comments)
        return extra ? `${md.trimEnd()}\n\n${extra}\n` : md
      },
      setMarkdown: (markdown) => setMarkdown(editor, markdown),
      doc,
      agents: {
        join(info) {
          if (!doc) throw new Error('Agent 需要协作文档：给 Root 传 doc')
          return joinAgent(doc, info, {
            schema: editor.schema,
            markdown: () => markdownOf(editor),
            elements: () => getElements(editor),
          })
        },
      },
      versions: collab && { restoreVersion: collab.restoreVersion, diffVersion: collab.diffVersion },
    }),
    [editor, blocks, doc, collab],
  )

  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null)
  const ctx = useMemo<InkwellContextValue>(
    () => ({
      editor,
      motion: resolved,
      touch,
      slash,
      contextMenu: menu,
      blockMenu: getBlockMenu,
      selectionMenu: getSelectionMenu,
      scheme,
      components: components ?? {},
      codeBlock: codeBlock ?? {},
      root: rootEl,
      doc,
      collab,
    }),
    [editor, resolved, touch, scheme, slash, menu, getBlockMenu, getSelectionMenu, components, codeBlock, rootEl, doc, collab],
  )

  return (
    <InkwellContext value={ctx}>
      <div
        ref={setRootEl}
        className={className ? `ink-root ${className}` : 'ink-root'}
        data-ink-scheme={scheme}
        data-ink-motion={resolved.enabled ? 'on' : 'off'}
        data-ink-input={touch ? 'touch' : 'pointer'}
        style={{ ...vars, ...style } as CSSProperties}
      >
        {children}
      </div>
    </InkwellContext>
  )
}
