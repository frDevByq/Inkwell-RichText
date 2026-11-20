import { EditorContent } from '@tiptap/react'
import { type CSSProperties, useState } from 'react'
import { Caret } from './Caret'
import { CompositionMirror } from './CompositionMirror'
import { useInkwell } from './context'
import { SlashMenu as DefaultSlashMenu } from './slash/SlashMenu'

export interface InkwellContentProps {
  className?: string
  style?: CSSProperties
  /** 关闭自定义光标，回退到原生光标 */
  nativeCaret?: boolean
}

/** 正文区域：编辑器本体 + 光标覆盖层 + 拼音镜像层 + 斜杠菜单 */
export function Content({ className, style, nativeCaret = false }: InkwellContentProps) {
  const { editor, motion, components } = useInkwell()
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const SlashMenu = components.SlashMenu === undefined ? DefaultSlashMenu : components.SlashMenu
  const cls = ['ink-content', !nativeCaret && 'ink-custom-caret', className].filter(Boolean).join(' ')

  return (
    <div ref={setHost} className={cls} style={style}>
      <EditorContent editor={editor} className="ink-editor" />
      {host && !nativeCaret && <Caret host={host} />}
      {host && motion.enabled && motion.typing.composition && <CompositionMirror host={host} />}
      {SlashMenu && <SlashMenu />}
    </div>
  )
}
