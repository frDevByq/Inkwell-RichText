import {
  type AttrsSpec,
  type AttrValues,
  type BlockSpec,
  createBlockNode,
  createInlineNode,
  type InlineSpec,
  normalizeAttrs,
} from '@inkwell/core'
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { type ComponentType, type CSSProperties, type ReactNode, useCallback, useSyncExternalStore } from 'react'

export interface ElementRenderProps<A extends AttrsSpec> {
  attrs: AttrValues<A>
  /** 按声明规整后写回（数值夹取、枚举校验） */
  updateAttrs: (patch: Partial<AttrValues<A>>) => void
  /** 节点被选中（NodeSelection） */
  selected: boolean
  editable: boolean
  editor: Editor
  node: PMNode
  getPos: () => number | undefined
  deleteNode: () => void
}

export interface EditableProps {
  className?: string
  style?: CSSProperties
  as?: 'div' | 'span'
}

/** 标出 content 为 'inline' / 'blocks' 的元素里的可编辑区域 */
export function Editable({ className, style, as = 'div' }: EditableProps) {
  return <NodeViewContent as={as as "div"} className={className ? `ink-editable ${className}` : 'ink-editable'} style={style} />
}

/** 订阅 editor.isEditable */
export function useEditable(editor: Editor): boolean {
  const sub = useCallback(
    (cb: () => void) => {
      editor.on('transaction', cb)
      editor.on('update', cb)
      return () => {
        editor.off('transaction', cb)
        editor.off('update', cb)
      }
    },
    [editor],
  )
  const get = () => editor.isEditable
  return useSyncExternalStore(sub, get, get)
}

type Render<A extends AttrsSpec> = (props: ElementRenderProps<A>) => ReactNode

function viewOf<A extends AttrsSpec>(spec: { name: string; attrs?: A; className?: string }, render: Render<A>, inline: boolean) {
  // 作为组件渲染，render 里可以使用 hooks
  const Body = render as ComponentType<ElementRenderProps<A>>
  const View: ComponentType<ReactNodeViewProps> = ({ node, editor, getPos, selected, updateAttributes, deleteNode }) => {
    const editable = useEditable(editor)
    const updateAttrs = (patch: Partial<AttrValues<A>>) =>
      updateAttributes(normalizeAttrs(spec.attrs ?? ({} as A), patch as Record<string, unknown>))
    return (
      <NodeViewWrapper
        as={inline ? 'span' : 'div'}
        className={['ink-el', `ink-el-${spec.name}`, spec.className].filter(Boolean).join(' ')}
        data-selected={selected || undefined}
      >
        <Body
          attrs={node.attrs as AttrValues<A>}
          updateAttrs={updateAttrs}
          selected={selected}
          editable={editable}
          editor={editor}
          node={node}
          getPos={getPos}
          deleteNode={deleteNode}
        />
      </NodeViewWrapper>
    )
  }
  View.displayName = `InkElement(${spec.name})`
  return View
}

export type DefineBlockSpec<A extends AttrsSpec> = BlockSpec<A, ReactNode> & {
  render: Render<A>
  /** NodeView 外层附加 class */
  className?: string
}

/**
 * 一处声明，处处可用：渲染、斜杠指令、输入规则、Markdown directive、飞书映射、Agent 说明。
 * 返回 Tiptap Node 扩展，放进 `<Inkwell.Root extensions>` 即可。
 */
export function defineBlock<const A extends AttrsSpec>(spec: DefineBlockSpec<A>) {
  const View = viewOf(spec, spec.render, false)
  // 原子块的事件交给组件自己处理（输入框、滑块等），内容块交给 PM
  const atom = (spec.content ?? 'none') === 'none'
  return createBlockNode(
    spec,
    ReactNodeViewRenderer(View, {
      as: 'div',
      className: 'ink-el-host',
      stopEvent: atom ? ({ event }) => !!(event.target as Element | null)?.closest?.('input, textarea, select, button, [data-ink-interactive]') : undefined,
    }),
  )
}

export type DefineInlineSpec<A extends AttrsSpec> = InlineSpec<A, ReactNode> & {
  render: Render<A>
  className?: string
}

/** 行内原子元素（@人、日期、公式…） */
export function defineInline<const A extends AttrsSpec>(spec: DefineInlineSpec<A>) {
  const View = viewOf(spec, spec.render, true)
  return createInlineNode(
    spec,
    ReactNodeViewRenderer(View, {
      as: 'span',
      className: 'ink-el-host',
      stopEvent: ({ event }) => !!(event.target as Element | null)?.closest?.('input, textarea, select, button, [data-ink-interactive]'),
    }),
  )
}

export { defineMark } from '@inkwell/core'
