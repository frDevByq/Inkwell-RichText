import type { Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { springEasing } from '@inkwell/core'
import { type PointerEvent as ReactPointerEvent, useLayoutEffect, useRef, useState } from 'react'
import { useInkwell } from '../context'
import { defineBlock } from '../define'
import { hostOf } from '../host'
import s from './elements.module.css'
import { svgIcon } from './icon'

const readAsDataURL = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })

const isImage = (f: File) => f.type.startsWith('image/')

/**
 * 插入图片文件：先用本地预览 URL 插入（带上传中状态），宿主 uploadFile 返回后替换为正式地址；
 * 未注入 uploadFile 时内联为 data URL（不发任何网络请求）。
 */
export async function insertImageFiles(editor: Editor, files: File[], pos?: number) {
  const images = files.filter(isImage)
  if (!images.length) return
  const { uploadFile } = hostOf(editor)
  for (const file of images) {
    const temp = uploadFile ? URL.createObjectURL(file) : await readAsDataURL(file)
    const node = { type: 'image', attrs: { src: temp, alt: file.name.replace(/\.[^.]+$/, ''), uploading: !!uploadFile } }
    const at = pos ?? editor.state.selection.to
    editor.chain().focus().insertContentAt(at, node).run()
    if (!uploadFile) continue
    const replace = (attrs: Record<string, unknown>) => {
      const { state } = editor
      let target = -1
      state.doc.descendants((n, p) => {
        if (target < 0 && n.type.name === 'image' && n.attrs.src === temp) target = p
        return target < 0
      })
      if (target >= 0) editor.view.dispatch(state.tr.setNodeMarkup(target, undefined, { ...state.doc.nodeAt(target)!.attrs, ...attrs }).setMeta('addToHistory', false))
    }
    uploadFile(file).then(
      (url) => {
        replace({ src: url, uploading: false })
        URL.revokeObjectURL(temp)
      },
      () => replace({ uploading: false, error: true }),
    )
  }
}

/** 打开系统文件选择框 */
export function pickImages(editor: Editor) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.multiple = true
  input.onchange = () => void insertImageFiles(editor, Array.from(input.files ?? []))
  input.click()
}

const MIN_W = 80

/** 图片：拖入、粘贴、拖动两侧手柄缩放、说明文字。上传由宿主通过 Root 的 uploadFile 注入 */
export const ImageBlock = defineBlock({
  name: 'image',
  attrs: {
    src: { type: 'string', default: '' },
    alt: { type: 'string', default: '' },
    caption: { type: 'string', default: '', description: '图片下方的说明文字' },
    width: { type: 'number', default: 0, min: 0, description: '显示宽度 px，0 为原始宽度（不超过正文列宽）' },
    uploading: { type: 'boolean', default: false },
    error: { type: 'boolean', default: false },
  },
  slash: {
    title: '图片',
    icon: svgIcon(
      <>
        <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
        <circle cx="9" cy="10" r="1.6" />
        <path d="m20.5 16-4.5-4.5L7 19.5" />
      </>,
    ),
    keywords: ['image', 'img', 'picture', 'tupian', 'tp'],
    group: '媒体',
    run: ({ editor, range }) => {
      editor.chain().focus().deleteRange(range).run()
      pickImages(editor)
    },
  },
  agent: { description: '图片，src 为地址，caption 为说明，width 为显示宽度（0 自适应）', example: '![说明](https://example.com/a.png)' },
  extend: {
    addProseMirrorPlugins() {
      const editor = this.editor
      return [
        new Plugin({
          key: new PluginKey('inkImageDrop'),
          props: {
            handlePaste: (_view, event) => {
              const files = Array.from(event.clipboardData?.files ?? []).filter(isImage)
              if (!files.length) return false
              void insertImageFiles(editor, files)
              return true
            },
            handleDrop: (view, event, _slice, moved) => {
              if (moved) return false
              const files = Array.from(event.dataTransfer?.files ?? []).filter(isImage)
              if (!files.length) return false
              const hit = view.posAtCoords({ left: event.clientX, top: event.clientY })
              void insertImageFiles(editor, files, hit?.pos)
              return true
            },
          },
        }),
      ]
    },
  },
  render: function ImageView({ attrs, updateAttrs, selected, editable }) {
    const { motion: m } = useInkwell()
    const frame = useRef<HTMLDivElement | null>(null)
    const [drag, setDrag] = useState<number | null>(null)
    const width = drag ?? (attrs.width || null)

    const startResize = (side: 'left' | 'right') => (e: ReactPointerEvent) => {
      const el = frame.current
      const host = el?.parentElement
      if (!el || !host) return
      e.preventDefault()
      e.stopPropagation()
      const x0 = e.clientX
      const w0 = el.getBoundingClientRect().width
      const max = host.getBoundingClientRect().width
      const target = e.currentTarget as HTMLElement
      target.setPointerCapture(e.pointerId)
      let last = w0
      // 居中显示：两侧同时伸缩，所以位移计两倍
      const move = (ev: PointerEvent) => {
        const dx = (ev.clientX - x0) * (side === 'right' ? 2 : -2)
        last = Math.round(Math.min(max, Math.max(MIN_W, w0 + dx)))
        setDrag(last)
      }
      const up = () => {
        target.removeEventListener('pointermove', move)
        target.removeEventListener('pointerup', up)
        target.removeEventListener('pointercancel', up)
        releasedAt.current = performance.now()
        setDrag(null)
        updateAttrs({ width: last >= max - 1 ? 0 : last })
      }
      target.addEventListener('pointermove', move)
      target.addEventListener('pointerup', up)
      target.addEventListener('pointercancel', up)
    }

    // 宽度变化（撤销、Agent 修改）用弹簧过渡；拖动过程中以及刚松手时跟手，不做动画
    const prevW = useRef<number | null>(null)
    const releasedAt = useRef(0)
    useLayoutEffect(() => {
      const el = frame.current
      if (!el) return
      const w = el.getBoundingClientRect().width
      const prev = prevW.current
      prevW.current = w
      if (drag != null || !m.enabled || !prev || Math.abs(prev - w) <= 1) return
      if (performance.now() - releasedAt.current < 300) return
      const c = springEasing(m.spring)
      el.animate([{ width: `${prev}px` }, { width: `${w}px` }], { duration: c.duration, easing: c.easing })
    }, [attrs.width, drag, m])

    return (
      <figure className={s.figure} data-selected={selected || undefined} contentEditable={false}>
        <div
          ref={frame}
          className={s.frame}
          data-uploading={attrs.uploading || undefined}
          data-error={attrs.error || undefined}
          style={{ width: width ? `${width}px` : undefined }}
        >
          {attrs.src ? (
            <img className={s.img} src={attrs.src} alt={attrs.alt} draggable={false} />
          ) : (
            <div className={s.placeholder}>没有图片地址</div>
          )}
          {attrs.uploading && <div className={s.uploading}>上传中…</div>}
          {editable && (
            <>
              <span className={s.handle} data-side="left" onPointerDown={startResize('left')} data-ink-interactive="" />
              <span className={s.handle} data-side="right" onPointerDown={startResize('right')} data-ink-interactive="" />
            </>
          )}
          {drag != null && <span className={s.size}>{drag}px</span>}
        </div>
        {(attrs.caption || (editable && selected)) &&
          (editable ? (
            <input
              className={s.caption}
              value={attrs.caption}
              placeholder="添加说明"
              aria-label="图片说明"
              onChange={(e) => updateAttrs({ caption: e.target.value })}
            />
          ) : (
            <figcaption className={s.captionText}>{attrs.caption}</figcaption>
          ))}
      </figure>
    )
  },
})
