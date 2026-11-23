import type { Node as PMNode, Schema } from '@tiptap/pm/model'
import * as Y from 'yjs'
import type { ResolvedUser } from './types'
import { isDeletedType, pmFromRelative, relativeFromPm } from './ywalk'

/**
 * 评论锚点：起止两个 Y.RelativePosition（JSON），前后增删文字不会漂移。
 * block / quote 是创建时的快照：锚定的文字被删光后（已脱离）仍能显示原文。
 */
export interface CommentAnchor {
  from: unknown
  to: unknown
  block: string | null
  quote: string
}

export interface CommentReaction {
  emoji: string
  /** 用户 ID，按时间先后 */
  users: string[]
}

export interface CommentMessage {
  id: string
  /** 用户 ID */
  by: string
  at: number
  /** 纯文本，@成员 写作 `@名字` */
  body: string
  editedAt?: number
  /** 被 @ 的用户 ID */
  mentions: string[]
  reactions: CommentReaction[]
}

export interface CommentThread {
  id: string
  anchor: CommentAnchor
  createdBy: string
  createdAt: number
  resolved: boolean
  resolvedBy?: string
  resolvedAt?: number
  messages: CommentMessage[]
  /** 锚定的文字已全部删除 */
  detached: boolean
}

export interface MentionEvent {
  thread: CommentThread
  message: CommentMessage
  /** 被 @ 的用户 */
  user: ResolvedUser
}

export interface CommentStream {
  /** 追加文字 */
  write(chunk: string): void
  /** 写完，返回最终的消息 */
  end(): CommentMessage
  /** 停止；已写入的保留，什么都没写时删掉这条消息 */
  abort(): void
  readonly id: string
}

export interface CommentsApi {
  /** 按创建时间排序；在正文里的先后由编辑器决定（见 commentRange） */
  list(): CommentThread[]
  get(id: string): CommentThread | null
  /** 新建线程，body 是第一条消息 */
  create(input: { anchor: CommentAnchor; body: string; id?: string; by?: string; mentions?: string[] }): CommentThread
  reply(threadId: string, body: string, options?: { by?: string; mentions?: string[] }): CommentMessage
  /** 流式回复：消息先出现，文字逐步追加 */
  stream(threadId: string, options?: { by?: string }): CommentStream
  edit(threadId: string, messageId: string, body: string): void
  /** 删除消息；删掉最后一条时整个线程一起删除 */
  removeMessage(threadId: string, messageId: string): void
  resolve(threadId: string, by?: string): void
  reopen(threadId: string): void
  remove(threadId: string): void
  /** 表情回应：已回应过则取消 */
  react(threadId: string, messageId: string, emoji: string, by?: string): void
  /**
   * 有人被 @：只对本机发出的消息触发（含进程内 Agent），其他标签页同步来的不触发，所以每条消息只触发一次。
   */
  onMention(cb: (e: MentionEvent) => void): () => void
}

/** 进程内 Agent 写入主文档时用的 origin 都带这个标记：它们发出的 @ 也算本机 */
export const AGENT_ORIGIN = Symbol('inkAgentOrigin')

const rid = () => Math.random().toString(36).slice(2, 10)
export const createCommentId = () => `c_${rid()}`

type YThread = Y.Map<unknown>
type YMessage = Y.Map<unknown>

const commentsOf = (ydoc: Y.Doc) => ydoc.getMap<YThread>('comments')

/** body 里出现的 `@名字`（名字长的优先，避免「墨小」吃掉「墨小助」） */
export function mentionsIn(body: string, users: ResolvedUser[]): string[] {
  const out: string[] = []
  let rest = body
  for (const u of [...users].sort((a, b) => b.name.length - a.name.length)) {
    const tag = `@${u.name}`
    if (rest.includes(tag)) {
      out.push(u.id)
      rest = rest.split(tag).join(' ')
    }
  }
  return out
}

function readMessage(m: YMessage): CommentMessage {
  const reactions: CommentReaction[] = []
  const rx = m.get('reactions') as Y.Map<number> | undefined
  if (rx) {
    const byEmoji = new Map<string, [string, number][]>()
    rx.forEach((at, key) => {
      const [emoji, user] = key.split('\u0000') as [string, string]
      byEmoji.set(emoji, [...(byEmoji.get(emoji) ?? []), [user, at]])
    })
    for (const [emoji, us] of byEmoji) reactions.push({ emoji, users: us.sort((a, b) => a[1] - b[1]).map((u) => u[0]) })
    reactions.sort((a, b) => a.emoji.localeCompare(b.emoji))
  }
  const editedAt = m.get('editedAt') as number | undefined
  return {
    id: m.get('id') as string,
    by: m.get('by') as string,
    at: m.get('at') as number,
    body: (m.get('body') as Y.Text | undefined)?.toString() ?? '',
    ...(editedAt ? { editedAt } : {}),
    mentions: (m.get('mentions') as string[] | undefined) ?? [],
    reactions,
  }
}

/** 锚点是否已脱离：所在结构被删，或范围内的文字全部删掉 */
export function isDetached(ydoc: Y.Doc, anchor: CommentAnchor): boolean {
  try {
    const a = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(anchor.from), ydoc)
    const b = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(anchor.to), ydoc)
    if (!a || !b || isDeletedType(a.type) || isDeletedType(b.type)) return true
    return a.type === b.type && a.index >= b.index
  } catch {
    return true
  }
}

function readThread(ydoc: Y.Doc, t: YThread): CommentThread {
  const anchor = t.get('anchor') as CommentAnchor
  const resolvedBy = t.get('resolvedBy') as string | undefined
  const resolvedAt = t.get('resolvedAt') as number | undefined
  return {
    id: t.get('id') as string,
    anchor,
    createdBy: t.get('createdBy') as string,
    createdAt: t.get('createdAt') as number,
    resolved: !!t.get('resolved'),
    ...(resolvedBy ? { resolvedBy } : {}),
    ...(resolvedAt ? { resolvedAt } : {}),
    messages: ((t.get('messages') as Y.Array<YMessage> | undefined)?.toArray() ?? []).map(readMessage),
    detached: isDetached(ydoc, anchor),
  }
}

function newMessage(by: string, body: string, mentions: string[]): YMessage {
  const m = new Y.Map<unknown>()
  m.set('id', `m_${rid()}`)
  m.set('by', by)
  m.set('at', Date.now())
  m.set('body', new Y.Text(body))
  m.set('mentions', mentions)
  m.set('reactions', new Y.Map<number>())
  return m
}

/**
 * 评论存在 Y 文档的 `comments` 里（线程 → 消息 → 表情都是嵌套的 Y 类型，并发回复互不覆盖）。
 * 写进哪个 Y.Doc 就记在谁名下：主文档用当前用户，Agent 用自己的文档。
 */
export function createComments(ydoc: Y.Doc, me: () => ResolvedUser, users: () => ResolvedUser[], origin: unknown): CommentsApi {
  const map = commentsOf(ydoc)
  const thread = (id: string) => {
    const t = map.get(id)
    if (!t) throw new Error(`找不到评论 ${id}`)
    return t
  }
  const messagesOf = (t: YThread) => t.get('messages') as Y.Array<YMessage>
  const message = (threadId: string, messageId: string) => {
    const arr = messagesOf(thread(threadId))
    const i = arr.toArray().findIndex((m) => m.get('id') === messageId)
    if (i < 0) throw new Error(`找不到消息 ${messageId}`)
    return { arr, i, m: arr.get(i) }
  }
  const tx = (fn: () => void) => ydoc.transact(fn, origin)
  const mentionsFor = (body: string, given?: string[]) => given ?? mentionsIn(body, users())

  const listeners = new Set<(e: MentionEvent) => void>()
  let observing = false
  const observe = () => {
    if (observing) return
    observing = true
    map.observeDeep((events, tr) => {
      if (!listeners.size) return
      const local = tr.local || (typeof tr.origin === 'object' && tr.origin != null && AGENT_ORIGIN in tr.origin)
      if (!local) return
      // 新增的消息：线程本身新增（第一条消息）或消息数组新增
      const added: [string, YMessage][] = []
      for (const e of events) {
        if (e.target === map) {
          for (const [key, change] of e.changes.keys) {
            if (change.action !== 'add') continue
            const t = map.get(key)
            const first = t && messagesOf(t)?.get(0)
            if (first) added.push([key, first])
          }
        } else if (e.target instanceof Y.Array && e.target.parent instanceof Y.Map && e.target.parent.parent === map) {
          const tid = e.target.parent.get('id') as string
          for (const item of e.changes.added) for (const c of item.content.getContent()) if (c instanceof Y.Map) added.push([tid, c])
        }
      }
      if (!added.length) return
      const all = users()
      for (const [tid, m] of added) {
        const ids = (m.get('mentions') as string[] | undefined) ?? []
        if (!ids.length) continue
        const t = map.get(tid)
        if (!t) continue
        const th = readThread(ydoc, t)
        const msg = readMessage(m)
        for (const uid of ids) {
          const user = all.find((u) => u.id === uid)
          if (user) for (const l of [...listeners]) l({ thread: th, message: msg, user })
        }
      }
    })
  }

  return {
    list: () =>
      [...map.values()].map((t) => readThread(ydoc, t)).sort((a, b) => a.createdAt - b.createdAt),
    get: (id) => {
      const t = map.get(id)
      return t ? readThread(ydoc, t) : null
    },
    create({ anchor, body, id = createCommentId(), by = me().id, mentions }) {
      if (map.has(id)) throw new Error(`评论 ${id} 已存在`)
      const t = new Y.Map<unknown>()
      tx(() => {
        t.set('id', id)
        t.set('anchor', anchor)
        t.set('createdBy', by)
        t.set('createdAt', Date.now())
        t.set('resolved', false)
        const arr = new Y.Array<YMessage>()
        arr.push([newMessage(by, body, mentionsFor(body, mentions))])
        t.set('messages', arr)
        map.set(id, t)
      })
      return readThread(ydoc, t)
    },
    reply(threadId, body, { by = me().id, mentions } = {}) {
      const t = thread(threadId)
      const m = newMessage(by, body, mentionsFor(body, mentions))
      tx(() => {
        messagesOf(t).push([m])
        // 回复已解决的线程：重新打开
        if (t.get('resolved')) t.set('resolved', false)
      })
      return readMessage(m)
    },
    stream(threadId, { by = me().id } = {}) {
      const t = thread(threadId)
      const m = newMessage(by, '', [])
      tx(() => messagesOf(t).push([m]))
      const text = m.get('body') as Y.Text
      let done = false
      const id = m.get('id') as string
      return {
        id,
        write(chunk) {
          if (done) throw new Error('回复已结束')
          if (chunk) tx(() => text.insert(text.length, chunk))
        },
        end() {
          done = true
          const body = text.toString()
          const mentions = mentionsIn(body, users())
          if (mentions.length) tx(() => m.set('mentions', mentions))
          return readMessage(m)
        },
        abort() {
          if (done) return
          done = true
          if (!text.length && map.has(threadId)) {
            const arr = messagesOf(t)
            const i = arr.toArray().indexOf(m)
            if (i >= 0) tx(() => arr.delete(i))
          }
        },
      }
    },
    edit(threadId, messageId, body) {
      const { m } = message(threadId, messageId)
      const text = m.get('body') as Y.Text
      if (text.toString() === body) return
      tx(() => {
        text.delete(0, text.length)
        text.insert(0, body)
        m.set('editedAt', Date.now())
        m.set('mentions', mentionsIn(body, users()))
      })
    },
    removeMessage(threadId, messageId) {
      const { arr, i } = message(threadId, messageId)
      tx(() => {
        if (arr.length === 1) map.delete(threadId)
        else arr.delete(i)
      })
    },
    resolve(threadId, by = me().id) {
      const t = thread(threadId)
      tx(() => {
        t.set('resolved', true)
        t.set('resolvedBy', by)
        t.set('resolvedAt', Date.now())
      })
    },
    reopen(threadId) {
      const t = thread(threadId)
      if (t.get('resolved')) tx(() => t.set('resolved', false))
    },
    remove(threadId) {
      if (map.has(threadId)) tx(() => map.delete(threadId))
    },
    react(threadId, messageId, emoji, by = me().id) {
      const { m } = message(threadId, messageId)
      const rx = m.get('reactions') as Y.Map<number>
      const key = `${emoji}\u0000${by}`
      tx(() => {
        if (rx.has(key)) rx.delete(key)
        else rx.set(key, Date.now())
      })
    },
    onMention(cb) {
      observe()
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
  }
}

/* ------------------------------------------------------------------ */
/* 锚点与 ProseMirror 坐标互转 */

/** 选区（ProseMirror 坐标）→ 锚点。fragment 必须与 doc 一致（编辑器或 Agent 的正文） */
export function createAnchor(fragment: Y.XmlFragment, doc: PMNode, from: number, to: number): CommentAnchor | null {
  const schema = doc.type.schema
  const a = relativeFromPm(fragment, schema, from, 0)
  const b = relativeFromPm(fragment, schema, to, -1)
  if (!a || !b) return null
  // 最内层带 ID 的块：从 from 所在位置向外找
  let block: string | null = null
  const $from = doc.resolve(from)
  for (let d = $from.depth; d > 0; d--) {
    // 列表项的首段没有自己的 ID 注释（Markdown 里列表项 ID 写在首行末尾）：记到列表项上
    if (d > 1 && $from.index(d - 1) === 0 && /^(listItem|taskItem)$/.test($from.node(d - 1).type.name)) continue
    const id = $from.node(d).attrs.id
    if (typeof id === 'string' && id) {
      block = id
      break
    }
  }
  if (!block) {
    const id = doc.nodeAt(from)?.attrs.id
    if (typeof id === 'string' && id) block = id
  }
  return {
    from: Y.relativePositionToJSON(a),
    to: Y.relativePositionToJSON(b),
    block,
    quote: doc.textBetween(from, to, '\n', '￼').slice(0, 500),
  }
}

/** 锚点 → 当前 ProseMirror 范围；已脱离返回 null */
export function commentRange(fragment: Y.XmlFragment, schema: Schema, anchor: CommentAnchor): { from: number; to: number } | null {
  try {
    const from = pmFromRelative(fragment, schema, Y.createRelativePositionFromJSON(anchor.from))
    const to = pmFromRelative(fragment, schema, Y.createRelativePositionFromJSON(anchor.to))
    if (from == null || to == null || to <= from) return null
    return { from, to }
  } catch {
    return null
  }
}

/* ------------------------------------------------------------------ */
/* 导出：文末的 :::comments 块 */

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ')
const fmt = (t: number) => {
  const d = new Date(t)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/**
 * 评论 → Inkwell Markdown（`::::comments` 容器，每个线程一个 `:::thread`）。
 * 导入时整块忽略：评论的权威数据在 Y 文档里，这里只是给人和 Agent 读的副本。
 */
export function commentsToMarkdown(threads: CommentThread[], userName: (id: string) => string, { resolved = false } = {}): string {
  const shown = threads.filter((t) => resolved || !t.resolved)
  if (!shown.length) return ''
  // 外层容器的冒号要比内层多
  const out = ['::::comments']
  for (const t of shown) {
    const attrs = [`id=${t.id}`]
    if (t.anchor.block) attrs.push(`block=${t.anchor.block}`)
    attrs.push(`quote="${esc(t.anchor.quote)}"`)
    if (t.resolved) attrs.push('resolved=true')
    if (t.detached) attrs.push('detached=true')
    out.push(`:::thread{${attrs.join(' ')}}`)
    t.messages.forEach((m, i) => {
      if (i) out.push('')
      // 消息正文里的空行会把一条消息拆成多段：压成单个换行
      out.push(`**${userName(m.by)}**（${fmt(m.at)}）：${m.body.replace(/\n{2,}/g, '\n')}`)
    })
    out.push(':::')
  }
  out.push('::::')
  return out.join('\n')
}
