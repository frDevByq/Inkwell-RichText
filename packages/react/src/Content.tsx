import { EditorContent } from '@tiptap/react'
import { type CSSProperties, useState } from 'react'
import { BlockHandle } from './block/BlockHandle'
import { Caret } from './Caret'
import { RemoteCarets } from './collab/RemoteCarets'
import { CompositionMirror } from './CompositionMirror'
import { useInkwell } from './context'
import { Selection } from './Selection'
import { ContextMenu as DefaultContextMenu } from './menu/ContextMenu'
import { SelectionMenu as DefaultSelectionMenu } from './menu/SelectionMenu'
import { SlashMenu as DefaultSlashMenu } from './slash/SlashMenu'

export interface InkwellContentProps {
  className?: string
  style?: CSSProperties
  /** 关闭自定义光标，回退到原生光标（触屏模式下总是原生） */
  nativeCaret?: boolean
  /** 关闭自定义选区（弹簧动画），回退到原生选区（触屏模式下总是原生） */
  nativeSelection?: boolean
  /** 左侧块拖拽柄，默认显示（只读时自动隐藏） */
  blockHandle?: boolean
}

/**
 * 正文区域：编辑器本体 + 选区层 + 光标覆盖层 + 拼音镜像层 + 块拖拽柄 + 斜杠菜单 + 选区浮动菜单 + 右键 / 块菜单。
 * 触屏模式下不渲染自定义光标 / 选区 / 拼音镜像：Android 输入法全程组字，系统选区手柄依赖原生选区。
 */
export function Content({ className, style, nativeCaret = false, nativeSelection = false, blockHandle = true }: InkwellContentProps) {
  const { editor, motion, components, doc, touch } = useInkwell()
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const SlashMenu = components.SlashMenu === undefined ? DefaultSlashMenu : components.SlashMenu
  const SelectionMenu = components.SelectionMenu === undefined ? DefaultSelectionMenu : components.SelectionMenu
  const ContextMenu = components.ContextMenu === undefined ? DefaultContextMenu : components.ContextMenu
  const customCaret = !touch && !nativeCaret
  const customSelection = !touch && !nativeSelection
  const cls = ['ink-content', customCaret && 'ink-custom-caret', customSelection && 'ink-custom-selection', className].filter(Boolean).join(' ')

  return (
    <div ref={setHost} className={cls} style={style}>
      {/* 选区层在正文之前，绘制在文字下方 */}
      {host && customSelection && <Selection host={host} />}
      <EditorContent editor={editor} className="ink-editor" />
      {host && customCaret && <Caret host={host} />}
      {host && doc && <RemoteCarets host={host} />}
      {host && !touch && motion.enabled && motion.typing.composition && <CompositionMirror host={host} />}
      {host && blockHandle && <BlockHandle host={host} />}
      {SlashMenu && <SlashMenu />}
      {SelectionMenu && <SelectionMenu />}
      {ContextMenu && <ContextMenu />}
    </div>
  )
}
