import type { CommentMessage, CommentThread, ResolvedUser } from '@inkwell/collab'
import { AnimatePresence, motion } from 'motion/react'
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useInkwell } from '../context'
import { Pressable } from '../Ripple'
import { timeAgo, useComments, useDocUsers, usePeers } from './hooks'
import s from './Comments.module.css'

export interface CommentRailProps {
  className?: string
  style?: CSSProperties
  /** 卡片之间的最小间距（px），默认 10 */
  gap?: number
  /** 表情回应候选 */
  reactions?: string[]
}

const EMOJI = ['👍', '🎉', '❤️', '👀', '✅']

type Api = ReturnType<typeof useComments>
interface Item {
  key: string
  /** null：正在新建的评论 */
  thread: CommentThread | null
  from: number
}

/**
 * 批注栏：卡片与正文里的锚点对齐，重叠时依次让开；选中的卡片停在自己的锚点上，前后的卡片向两侧让位。
 * 已脱离（锚定文字被删光）和已解决的线程排在下方。需要放在与正文同一个滚动容器里、紧挨正文的一栏。
 */
export function CommentRail({ className, style, gap = 10, reactions = EMOJI }: CommentRailProps) {
  const { editor, doc, motion: m } = useInkwell()
  const api = useComments()
  const lane = useRef<HTMLDivElement>(null)
  const heights = useRef(new Map<string, number>())
  const [tops, setTops] = useState<Map<string, number>>(() => new Map())
  const [measured, setMeasured] = useState(0)
  const [showResolved, setShowResolved] = useState(false)
  const spring = m.enabled ? { type: 'spring' as const, ...m.spring } : { duration: 0 }

  const byId = useMemo(() => new Map(api.threads.map((t) => [t.id, t])), [api.threads])
  const items = useMemo(() => {
    const out: Item[] = []
    for (const r of api.ranges) {
      const t = byId.get(r.id)
      if (t && !t.resolved) out.push({ key: r.id, thread: t, from: r.from })
    }
    if (api.draft) out.push({ key: 'draft', thread: null, from: api.draft.from })
    return out
  }, [api.ranges, api.draft, byId])
  const focus = api.draft ? 'draft' : api.active

  const layout = useCallback(() => {
    const el = lane.current
    if (!el || editor.isDestroyed) return
    const view = editor.view
    const top = el.getBoundingClientRect().top
    const size = view.state.doc.content.size
    const ys = items
      .map((it) => {
        let y = 0
        try {
          y = view.coordsAtPos(Math.min(it.from, size), 1).top - top
        } catch {}
        return { key: it.key, y, h: heights.current.get(it.key) ?? 72 }
      })
      .sort((a, b) => a.y - b.y)
    const out = new Map<string, number>()
    if (ys.length) {
      const t = ys.map((x) => x.y)
      const pin = Math.max(0, ys.findIndex((x) => x.key === focus))
      for (let i = pin + 1; i < ys.length; i++) t[i] = Math.max(ys[i]!.y, t[i - 1]! + ys[i - 1]!.h + gap)
      for (let i = pin - 1; i >= 0; i--) t[i] = Math.min(ys[i]!.y, t[i + 1]! - ys[i]!.h - gap)
      // 前面的卡片可以向上越过栏顶（选中的卡片优先对齐锚点），但不越过页面顶部；实在放不下才整体下移
      const floor = -Math.max(0, top + window.scrollY)
      if (t[0]! < floor) for (let i = 0; i < ys.length; i++) t[i] = Math.max(t[i]!, i ? t[i - 1]! + ys[i - 1]!.h + gap : floor)
      ys.forEach((x, i) => out.set(x.key, Math.round(t[i]!)))
    }
    setTops((prev) => (prev.size === out.size && [...out].every(([k, v]) => prev.get(k) === v) ? prev : out))
  }, [editor, items, focus, gap])

  useLayoutEffect(layout, [layout, measured])
  useLayoutEffect(() => {
    if (editor.isDestroyed) return
    // 正文重排（图片载入、字体、窗口宽度）也要重新对齐
    const ro = new ResizeObserver(() => layout())
    ro.observe(editor.view.dom)
    window.addEventListener('resize', layout)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', layout)
    }
  }, [editor, layout])

  const onHeight = useCallback((key: string, h: number) => {
    if (heights.current.get(key) === h) return
    heights.current.set(key, h)
    setMeasured((n) => n + 1)
  }, [])

  if (!doc) return null
  const detached = api.threads.filter((t) => !t.resolved && t.detached)
  const resolved = api.threads.filter((t) => t.resolved)
  let height = 0
  for (const it of items) height = Math.max(height, (tops.get(it.key) ?? 0) + (heights.current.get(it.key) ?? 0))

  return (
    <div className={[s.rail, className].filter(Boolean).join(' ')} style={style}>
      <div ref={lane} className={s.lane} style={{ height }}>
        <AnimatePresence initial={false}>
          {items.map((it) => {
            const top = tops.get(it.key)
            if (top == null) return null
            const active = it.key === focus
            return (
              <Slot key={it.key} id={it.key} top={top} active={active} spring={spring} onHeight={onHeight}>
                {it.thread ? (
                  <ThreadView thread={it.thread} active={active} api={api} reactions={reactions} />
                ) : (
                  <Draft api={api} />
                )}
              </Slot>
            )
          })}
        </AnimatePresence>
      </div>

      <AnimatePresence initial={false}>
        {detached.length > 0 && (
          <motion.section key="detached" className={s.section} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={spring}>
            <h4 className={s.sectionTitle}>已脱离 · 原文已删除</h4>
            {detached.map((t) => (
              <ThreadView key={t.id} thread={t} active={t.id === api.active} api={api} reactions={reactions} quote />
            ))}
          </motion.section>
        )}
        {resolved.length > 0 && (
          <motion.section key="resolved" className={s.section} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={spring}>
            <button type="button" className={s.sectionToggle} onClick={() => setShowResolved((v) => !v)} aria-expanded={showResolved}>
              <motion.span className={s.chevron} animate={{ rotate: showResolved ? 90 : 0 }} transition={spring}>
                ›
              </motion.span>
              已解决 · {resolved.length}
            </button>
            <AnimatePresence initial={false}>
              {showResolved && (
                <motion.div
                  key="list"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={spring}
                  style={{ overflow: 'hidden' }}
                >
                  {resolved.map((t) => (
                    <ThreadView key={t.id} thread={t} active={t.id === api.active} api={api} reactions={reactions} quote />
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  )
}

function Slot({
  id,
  top,
  active,
  spring,
  onHeight,
  children,
}: {
  id: string
  top: number
  active: boolean
  spring: object
  onHeight: (key: string, h: number) => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const report = () => onHeight(id, el.offsetHeight)
    report()
    const ro = new ResizeObserver(report)
    ro.observe(el)
    return () => ro.disconnect()
  }, [id, onHeight])
  return (
    <motion.div
      ref={ref}
      className={s.slot}
      initial={{ opacity: 0, x: 16, y: top }}
      animate={{ opacity: 1, x: active ? -8 : 0, y: top }}
      exit={{ opacity: 0, x: 16 }}
      transition={spring}
    >
      {children}
    </motion.div>
  )
}

/* ------------------------------------------------------------------ */

function Avatar({ user }: { user: ResolvedUser | null }) {
  return (
    <span className={s.avatar} style={{ '--peer': user?.color } as CSSProperties} data-agent={user?.kind === 'agent' || undefined}>
      {user?.avatar ? <img src={user.avatar} alt="" /> : Array.from(user?.name ?? '?')[0]}
    </span>
  )
}

/** 正文里的 @名字 按身份色标出 */
function Body({ text, users }: { text: string; users: ResolvedUser[] }) {
  const parts = useMemo(() => {
    const names = users.map((u) => u.name).filter(Boolean).sort((a, b) => b.length - a.length)
    if (!names.length) return [text]
    const re = new RegExp(`(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}))`, 'g')
    return text.split(re)
  }, [text, users])
  return (
    <>
      {parts.map((p, i) => {
        const u = i % 2 ? users.find((x) => `@${x.name}` === p) : null
        return u ? (
          <span key={i} className={s.mention} style={{ '--peer': u.color } as CSSProperties}>
            {p}
          </span>
        ) : (
          p
        )
      })}
    </>
  )
}

function ThreadView({
  thread,
  active,
  api,
  reactions,
  quote = false,
}: {
  thread: CommentThread
  active: boolean
  api: Api
  reactions: string[]
  quote?: boolean
}) {
  const { doc, motion: m } = useInkwell()
  const users = useDocUsers()
  const typing = usePeers().filter((p) => p.replying === thread.id && !p.self)
  const spring = m.enabled ? { type: 'spring' as const, ...m.spring } : { duration: 0 }
  const userOf = (id: string) => users.find((u) => u.id === id) ?? null
  const [first, ...rest] = thread.messages
  // 未选中时只显示首条与最后一条
  const shown = active || rest.length <= 1 ? rest : rest.slice(-1)
  const folded = rest.length - shown.length
  const me = doc?.user.id

  return (
    <div
      className={s.thread}
      data-active={active || undefined}
      data-resolved={thread.resolved || undefined}
      onClick={() => !active && api.setActive(thread.id)}
    >
      {quote && thread.anchor.quote && (
        <blockquote className={s.quote} data-detached={thread.detached || undefined}>
          {thread.anchor.quote}
        </blockquote>
      )}
      {first && (
        <Message
          message={first}
          user={userOf(first.by)}
          users={users}
          thread={thread}
          api={api}
          reactions={reactions}
          tools={
            <>
              {thread.resolved ? (
                <ToolButton title="重新打开" onClick={() => api.reopen(thread.id)}>↺</ToolButton>
              ) : (
                <ToolButton title="解决" onClick={() => api.resolve(thread.id)}>✓</ToolButton>
              )}
              {thread.createdBy === me && (
                <ToolButton title="删除评论" danger onClick={() => api.remove(thread.id)}>
                  ✕
                </ToolButton>
              )}
            </>
          }
        />
      )}
      {folded > 0 && <div className={s.folded}>还有 {folded} 条回复</div>}
      <AnimatePresence initial={false}>
        {shown.map((msg) => (
          <motion.div key={msg.id} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={spring}>
            <Message
              message={msg}
              user={userOf(msg.by)}
              users={users}
              thread={thread}
              api={api}
              reactions={reactions}
              tools={
                msg.by === me && (
                  <ToolButton title="删除回复" danger onClick={() => api.removeMessage(thread.id, msg.id)}>
                    ✕
                  </ToolButton>
                )
              }
            />
          </motion.div>
        ))}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {typing.map((p) => (
          <motion.div
            key={p.clientID}
            className={s.typing}
            style={{ '--peer': p.user.color } as CSSProperties}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={spring}
          >
            {p.user.name} 正在输入<span className={s.dots} />
          </motion.div>
        ))}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {active && !thread.resolved && (
          <motion.div
            key="reply"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={spring}
            style={{ overflow: 'hidden' }}
          >
            <Composer placeholder="回复，@ 提及成员或 Agent" submitLabel="回复" onSubmit={(body) => api.reply(thread.id, body)} onCancel={() => api.setActive(null)} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function ToolButton({ title, danger, onClick, children }: { title: string; danger?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className={s.tool}
      data-danger={danger || undefined}
      title={title}
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
    >
      {children}
    </button>
  )
}

function Message({
  message,
  user,
  users,
  thread,
  api,
  reactions,
  tools,
}: {
  message: CommentMessage
  user: ResolvedUser | null
  users: ResolvedUser[]
  thread: CommentThread
  api: Api
  reactions: string[]
  tools?: ReactNode
}) {
  const { doc } = useInkwell()
  const [picking, setPicking] = useState(false)
  const me = doc?.user.id
  return (
    <div className={s.message}>
      <div className={s.head}>
        <Avatar user={user} />
        <span className={s.name}>{user?.name ?? '未知'}</span>
        {user?.kind === 'agent' && <span className={s.badge}>AI</span>}
        <span className={s.time} title={new Date(message.at).toLocaleString()}>
          {timeAgo(message.at)}
          {message.editedAt ? ' · 已编辑' : ''}
        </span>
        <span className={s.tools}>
          <ToolButton title="表情回应" onClick={() => setPicking((v) => !v)}>
            ☺
          </ToolButton>
          {tools}
        </span>
      </div>
      <div className={s.body}>
        <Body text={message.body} users={users} />
      </div>
      {(message.reactions.length > 0 || picking) && (
        <div className={s.reactions}>
          {message.reactions.map((r) => (
            <button
              key={r.emoji}
              type="button"
              className={s.reaction}
              data-mine={(me && r.users.includes(me)) || undefined}
              title={r.users.map((id) => users.find((u) => u.id === id)?.name ?? id).join('、')}
              onClick={(e) => {
                e.stopPropagation()
                api.react(thread.id, message.id, r.emoji)
              }}
            >
              {r.emoji}
              <span>{r.users.length}</span>
            </button>
          ))}
          {picking &&
            reactions
              .filter((e) => !message.reactions.some((r) => r.emoji === e))
              .map((e) => (
                <button
                  key={e}
                  type="button"
                  className={s.reaction}
                  data-pick=""
                  onClick={(ev) => {
                    ev.stopPropagation()
                    api.react(thread.id, message.id, e)
                    setPicking(false)
                  }}
                >
                  {e}
                </button>
              ))}
        </div>
      )}
    </div>
  )
}

function Draft({ api }: { api: Api }) {
  const { doc } = useInkwell()
  const user = doc?.user ?? null
  return (
    <div className={s.thread} data-active="">
      <div className={s.head}>
        <Avatar user={user} />
        <span className={s.name}>{user?.name}</span>
      </div>
      <Composer autoFocus placeholder="添加评论，@ 提及成员或 Agent" submitLabel="评论" onSubmit={(body) => api.submit(body)} onCancel={() => api.cancel()} />
    </div>
  )
}

/* ------------------------------------------------------------------ */

/** 评论输入框：Enter 发送、Shift+Enter 换行、Esc 取消；输入 @ 弹出成员与 Agent 候选 */
export function Composer({
  placeholder,
  submitLabel = '发送',
  autoFocus,
  onSubmit,
  onCancel,
}: {
  placeholder?: string
  submitLabel?: string
  autoFocus?: boolean
  onSubmit: (body: string) => unknown
  onCancel?: () => void
}) {
  const { doc } = useInkwell()
  const users = useDocUsers()
  const ta = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')
  const [mention, setMention] = useState<{ q: string; start: number; index: number } | null>(null)
  const candidates = mention
    ? users
        .filter((u) => u.id !== doc?.user.id && u.name.toLowerCase().includes(mention.q.toLowerCase()))
        .sort((a, b) => Number(b.kind === 'agent') - Number(a.kind === 'agent'))
        .slice(0, 6)
    : []

  useLayoutEffect(() => {
    if (autoFocus) ta.current?.focus({ preventScroll: true })
  }, [autoFocus])
  // 自适应高度：textarea 是我们自己的 DOM，不归 ProseMirror 管
  useLayoutEffect(() => {
    const el = ta.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [text])

  const sync = (value: string, caret: number) => {
    setText(value)
    const hit = /@([^\s@]*)$/.exec(value.slice(0, caret))
    setMention(hit ? { q: hit[1]!, start: caret - hit[0].length, index: 0 } : null)
  }
  const pick = (u: ResolvedUser) => {
    const el = ta.current
    if (!el || !mention) return
    const caret = el.selectionStart
    const insert = `@${u.name} `
    const value = text.slice(0, mention.start) + insert + text.slice(caret)
    setText(value)
    setMention(null)
    const at = mention.start + insert.length
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(at, at)
    })
  }
  const submit = () => {
    const body = text.trim()
    if (!body) return
    onSubmit(body)
    setText('')
    setMention(null)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (mention && candidates.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const d = e.key === 'ArrowDown' ? 1 : -1
        setMention({ ...mention, index: (mention.index + d + candidates.length) % candidates.length })
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        pick(candidates[mention.index % candidates.length]!)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setMention(null)
        return
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onCancel?.()
    }
  }

  return (
    <div className={s.composer} onClick={(e) => e.stopPropagation()}>
      <textarea
        ref={ta}
        className={s.input}
        rows={1}
        value={text}
        placeholder={placeholder}
        onChange={(e) => sync(e.target.value, e.target.selectionStart)}
        onKeyDown={onKeyDown}
        onBlur={() => setMention(null)}
      />
      {mention && candidates.length > 0 && (
        <ul className={s.mentions} role="listbox">
          {candidates.map((u, i) => (
            <li
              key={u.id}
              role="option"
              aria-selected={i === mention.index % candidates.length}
              className={s.candidate}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(u)
              }}
            >
              <Avatar user={u} />
              <span>{u.name}</span>
              {u.kind === 'agent' && <span className={s.badge}>AI</span>}
            </li>
          ))}
        </ul>
      )}
      <div className={s.actions}>
        {onCancel && (
          <button type="button" className={s.cancel} onClick={onCancel}>
            取消
          </button>
        )}
        <Pressable className={s.submit} disabled={!text.trim()} onClick={submit}>
          {submitLabel}
        </Pressable>
      </div>
    </div>
  )
}
