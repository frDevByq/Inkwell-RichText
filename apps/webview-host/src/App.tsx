import { type ColorScheme, Inkwell, type InkwellDoc, type InkwellHandle, type ThemeInput } from '@inkwell/react'
import { type Channel, nativeUploadFile } from '@inkwell/webview'
import { type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { runCommand } from './commands'

interface AppProps {
  channel: Channel
  doc: InkwellDoc
}

/** 作者身份：由 native 通过 URL 传入（?user=&name=），缺省时为本次会话的临时身份 */
const params = new URLSearchParams(location.search)
const USER = { id: params.get('user') ?? `u_${Math.random().toString(36).slice(2, 8)}`, name: params.get('name') ?? '我' }

/** 参数校验：不符合时抛错，native 端会收到 handler_error */
function field<T>(params: unknown, key: string, check: (v: unknown) => v is T): T {
  const v = typeof params === 'object' && params !== null ? (params as Record<string, unknown>)[key] : undefined
  if (!check(v)) throw new Error(`参数 ${key} 类型错误`)
  return v
}

const isString = (v: unknown): v is string => typeof v === 'string'
const isBool = (v: unknown): v is boolean => typeof v === 'boolean'
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const optional = <T,>(check: (v: unknown) => v is T) => (v: unknown): v is T | undefined => v === undefined || check(v)

export function App({ channel, doc }: AppProps) {
  const ref = useRef<InkwellHandle>(null)
  const [base, setBase] = useState<'clear' | 'paper'>('clear')
  const [scheme, setScheme] = useState<ColorScheme>('light')
  const [editable, setEditable] = useState(true)
  const theme = useMemo<ThemeInput>(() => ({ base }), [base])
  const uploadFile = useMemo(() => nativeUploadFile(channel), [channel])

  // native → web 请求
  useEffect(() => {
    const editor = () => {
      const e = ref.current?.editor
      if (!e) throw new Error('编辑器未就绪')
      return e
    }
    const offs = [
      channel.handle('setContent', (params) => {
        const markdown = field(params, 'markdown', isString)
        ref.current?.setMarkdown(markdown)
        return null
      }),
      channel.handle('getMarkdown', () => {
        if (!ref.current) throw new Error('编辑器未就绪')
        return ref.current.getMarkdown()
      }),
      channel.handle('exec', (params) => runCommand(editor(), field(params, 'command', isString))),
      channel.handle('setTheme', (params) => {
        const b = field(params, 'base', optional(isString))
        const s = field(params, 'colorScheme', optional(isString))
        if (b !== undefined) {
          if (b !== 'clear' && b !== 'paper') throw new Error(`未知主题: ${b}`)
          setBase(b)
        }
        if (s !== undefined) {
          if (s !== 'light' && s !== 'dark') throw new Error(`未知配色: ${s}`)
          setScheme(s)
        }
        return null
      }),
      channel.handle('setReadOnly', (params) => {
        setEditable(!field(params, 'readOnly', isBool))
        return null
      }),
      channel.handle('setInsets', (params) => {
        const top = field(params, 'top', optional(isNumber))
        const bottom = field(params, 'bottom', optional(isNumber))
        const root = document.documentElement.style
        if (top !== undefined) root.setProperty('--ink-safe-top', `${top}px`)
        if (bottom !== undefined) root.setProperty('--ink-keyboard-inset', `${bottom}px`)
        return null
      }),
      channel.handle('focus', () => {
        editor().commands.focus()
        return true
      }),
      channel.handle('blur', () => {
        ;(editor().view.dom as HTMLElement).blur()
        return true
      }),
      channel.handle('flush', async () => {
        // InkwellDoc 目前没有暴露"等待持久化写完"的 API：持久化是 update 事件里的同步 request 发出的，
        // 这里只等文档载入完成并让出一个微任务，保证此前的 storage.save 已经投递到 native。
        await doc.whenLoaded
        await Promise.resolve()
        return true
      }),
    ]
    return () => offs.forEach((off) => off())
  }, [channel, doc])

  // 载入完成后通知 native
  useEffect(() => {
    let cancelled = false
    void doc.whenLoaded.then(() => {
      if (!cancelled) channel.emit('ready')
    })
    return () => {
      cancelled = true
    }
  }, [channel, doc])

  // 全局错误
  useEffect(() => {
    const onError = (e: ErrorEvent) => channel.emit('error', { message: e.message })
    const onRejection = (e: PromiseRejectionEvent) => channel.emit('error', { message: String(e.reason) })
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    }
  }, [channel])

  // 编辑后防抖 300ms 发送 change
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const onUpdate = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      channel.emit('change', { markdown: ref.current?.getMarkdown() ?? '' })
    }, 300)
  }, [channel])

  // 拦截正文里的链接点击，交给 native 打开
  const onClickCapture = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      const a = (e.target as Element).closest?.('a[href]')
      if (!a || !e.currentTarget.contains(a)) return
      e.preventDefault()
      e.stopPropagation()
      channel.emit('openLink', { href: a.getAttribute('href') })
    },
    [channel],
  )

  return (
    <div className="host" onClickCapture={onClickCapture}>
      <Inkwell.Root
        ref={ref}
        doc={doc}
        user={USER}
        theme={theme}
        colorScheme={scheme}
        editable={editable}
        uploadFile={uploadFile}
        onUpdate={onUpdate}
      >
        <Inkwell.Content />
        <Inkwell.KeyboardBar />
      </Inkwell.Root>
    </div>
  )
}
