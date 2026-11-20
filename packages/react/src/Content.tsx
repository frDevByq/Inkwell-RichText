import { EditorContent } from '@tiptap/react'
import { type CSSProperties, useState } from 'react'
import { Caret, type CaretShape } from './Caret'
import { CompositionMirror } from './CompositionMirror'
import { useInkwell } from './context'
import { SlashMenu as DefaultSlashMenu } from './slash/SlashMenu'

export interface InkwellContentProps {
  className?: string
  style?: CSSProperties
  /** 关闭自定义光标，回退到原生光标 */
  nativeCaret?: boolean
  /** 自定义光标形状：pin（竖线两端圆点，默认）或 bar */
  caretShape?: CaretShape
}

/** 正文区域：编辑器本体 + 光标覆盖层 + 拼音镜像层 + 斜杠菜单 */
export function Content({ className, style, nativeCaret = false, caretShape = 'pin' }: InkwellContentProps) {
  const { editor, motion, components } = useInkwell()
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const SlashMenu = components.SlashMenu === undefined ? DefaultSlashMenu : components.SlashMenu
  const cls = ['ink-content', !nativeCaret && 'ink-custom-caret', className].filter(Boolean).join(' ')

  return (
    <div ref={setHost} className={cls} style={style} data-caret-shape={nativeCaret ? undefined : caretShape}>
      <EditorContent editor={editor} className="ink-editor" />
      {host && !nativeCaret && <Caret host={host} shape={caretShape} />}
      {host && motion.enabled && motion.typing.composition && <CompositionMirror host={host} />}
      {SlashMenu && <SlashMenu />}
    </div>
  )
}
