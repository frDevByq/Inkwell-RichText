import type { BlockId, ElementMeta } from '@inkwell/core'
import { type ApplyResult, type BlockOp, type BlocksApi, createBlocksFor, type InkMarkdown } from '@inkwell/markdown'
import type { Node as PMNode, Schema } from '@tiptap/pm/model'
import { EditorState, type Transaction } from '@tiptap/pm/state'
import { updateYFragment, yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap'
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness'
import * as Y from 'yjs'
import {
  AGENT_ORIGIN,
  type CommentMessage,
  type CommentsApi,
  type CommentStream,
  commentsToMarkdown,
  createAnchor,
  createComments,
  type MentionEvent,
} from './comments'
import { type InkwellDoc, META_ORIGIN, registerClient, touchBlocks } from './doc'
import { blocksInRanges, changedRanges } from './touched'
import { type InkUser, type PresenceState, type ResolvedUser, resolveUser } from './types'
import { blockRelativePosition } from './ywalk'

/** Agent 所需的编辑器环境：schema 与 Markdown 转换器（由编辑器提供） */
export interface AgentEnv {
  schema: Schema
  markdown: () => InkMarkdown & { frontmatter?: string }
  elements: () => ElementMeta[]
}

export type StreamTarget = { after: BlockId | 'start' | 'end' } | { replace: BlockId }

export interface StreamOptions {
  /** 每 40ms 至少显示的字符数；积压越多显示越快。默认 2 */
  pace?: number
}

export interface AgentStream {
  /** 追加 Markdown 文本（可以是任意切分的片段） */
  write(chunk: string): void
  /** 写完：等剩余内容显示完，返回最终的块 ID */
  end(): Promise<BlockId[]>
  /** 立即停止，已经写入的内容保留 */
  abort(): void
  /** 目前为止写入的块 ID */
  readonly ids: BlockId[]
}

export interface AgentPeer {
  readonly user: ResolvedUser
  /** 该 Agent 的 Yjs clientID */
  readonly clientID: number
  /** 带块 ID 的整篇 Inkwell Markdown；comments: true 时文末附带未解决的评论（`::::comments`） */
  read(options?: { ids?: boolean; comments?: boolean }): string
  get(id: BlockId): string | null
  /** 语法说明 + 元素手册，放进 Agent 的系统提示 */
  manual(): string
  /** 原子执行块操作，作者记为该 Agent */
  apply(ops: BlockOp[]): ApplyResult
  /** 流式写入：内容逐步出现，有打字动画 */
  stream(target: StreamTarget, options?: StreamOptions): AgentStream
  /** 评论 API，作者记为该 Agent */
  readonly comments: CommentsApi
  /** 回复评论线程 */
  reply(threadId: string, body: string): CommentMessage
  /** 流式回复：线程里显示「正在输入」，文字逐步出现 */
  replyStream(threadId: string): CommentStream
  /** 有人在评论里 @ 了这个 Agent */
  onMention(cb: (e: MentionEvent) => void): () => void
  /** 显示 Agent 的光标：块内文字偏移，省略为块末；null 隐藏 */
  setCursor(at: { block: BlockId; offset?: number } | null): void
  /** 离开：断开同步、下线 */
  leave(): void
}

const MAIN = Symbol('inkMain')

/**
 * 进程内 Agent：一个独立 clientID 的 Y.Doc，与主文档互相交换 update。
 * 所以作者归属、光标、撤销隔离（不会被真人撤销）都与真人一致。
 * 写入时在 Agent 自己的文档上算出新 ProseMirror 文档，再用 updateYFragment 做最小差异写回 Y。
 */
export function joinAgent(doc: InkwellDoc, info: InkUser, env: AgentEnv): AgentPeer {
  const user = resolveUser(info, 'agent')
  const ydoc = new Y.Doc({ gc: false })
  const fragment = ydoc.getXmlFragment('content')
  const self = { agent: user.id, [AGENT_ORIGIN]: true }
  let left = false

  Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(doc.ydoc), MAIN)
  const fromMain = (u: Uint8Array, origin: unknown) => {
    if (origin !== self) Y.applyUpdate(ydoc, u, MAIN)
  }
  const toMain = (u: Uint8Array, origin: unknown) => {
    if (origin !== MAIN) doc.applyUpdate(u, self)
  }
  doc.ydoc.on('update', fromMain)
  ydoc.on('update', toMain)
  registerClient(ydoc, user)

  // awareness：Agent 自己的状态转发进主文档的 awareness（传输层会再转给其他标签页）
  const awareness = new Awareness(ydoc)
  const forward = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) => {
    const changed = [...added, ...updated, ...removed]
    if (changed.length) applyAwarenessUpdate(doc.awareness, encodeAwarenessUpdate(awareness, changed), self)
  }
  awareness.on('update', forward)
  awareness.setLocalState({ user, cursor: null } satisfies PresenceState)

  let session = 0
  const state = () => EditorState.create({ schema: env.schema, doc: yXmlFragmentToProseMirrorRootNode(fragment, env.schema) })
  const commit = (tr: Transaction) => {
    if (left) throw new Error('Agent 已离开')
    // 一段时间没写过：先留一个版本，方便回到 Agent 修改前
    if (Date.now() - session > 10 * 60_000) doc.versions.create({ auto: true, label: `${user.name} 修改前`, by: user.id })
    session = Date.now()
    ydoc.transact(() => {
      updateYFragment(ydoc, fragment, tr.doc, { mapping: new Map(), isOMark: new Map() })
      touchBlocks(ydoc, blocksInRanges(tr.doc, changedRanges(tr)), user.id)
    }, self)
  }
  const comments = createComments(ydoc, () => user, () => doc.users(), META_ORIGIN)
  const blocks: BlocksApi = createBlocksFor({
    schema: env.schema,
    state,
    markdown: env.markdown,
    elements: env.elements,
    dispatch: commit,
    comment(requests) {
      const pm = state().doc
      ydoc.transact(() => {
        for (const r of requests) {
          const anchor = createAnchor(fragment, pm, r.from, r.to)
          if (!anchor) throw new Error('无法定位评论位置')
          comments.create({ id: r.id, anchor, body: r.body })
        }
      }, META_ORIGIN)
    },
  })

  const setCursor: AgentPeer['setCursor'] = (at) => {
    if (left) return
    const rel = at ? blockRelativePosition(fragment, env.schema, at.block, at.offset) : null
    const json = rel && Y.relativePositionToJSON(rel)
    awareness.setLocalStateField('cursor', json ? { anchor: json, head: json } : null)
  }

  const stream = (target: StreamTarget, { pace = 2 }: StreamOptions = {}): AgentStream => {
    let full = ''
    let shown = 0
    let ids: BlockId[] = 'replace' in target ? [target.replace] : []
    /** 顶层块（列表里则是列表项）的 ID：重新渲染时先删掉它们再整体替换 */
    let tops: BlockId[] = [...ids]
    let ended = false
    let timer: ReturnType<typeof setInterval> | null = null
    let finish: ((ids: BlockId[]) => void) | null = null
    let fail: ((e: unknown) => void) | null = null

    const stop = () => {
      if (timer) clearInterval(timer)
      timer = null
      awareness.setLocalStateField('typing', false)
    }
    const render = (markdown: string) => {
      let res: ApplyResult
      if (!tops.length) {
        if (!markdown.trim()) return
        res = blocks.apply([{ op: 'insert', after: (target as { after: BlockId | 'start' | 'end' }).after, markdown }])
      } else {
        // 保持块 ID 稳定，updateYFragment 才能只追加新文字
        res = blocks.apply([
          ...tops.slice(1).map((id) => ({ op: 'delete', id }) as BlockOp),
          { op: 'replace', id: tops[0]!, markdown, ids },
        ])
      }
      ids = res.ids.flat()
      const d = state().doc
      const depthOf = (id: BlockId) => {
        let depth = -1
        d.descendants((n: PMNode, pos) => {
          if (depth >= 0) return false
          if (n.attrs.id === id) depth = d.resolve(pos).depth
          return !n.isTextblock
        })
        return depth
      }
      const top = ids.length ? depthOf(ids[0]!) : -1
      tops = ids.filter((id) => depthOf(id) === top)
      const last = ids[ids.length - 1]
      if (last) setCursor({ block: last })
    }
    const tick = () => {
      if (left) return stop()
      const backlog = full.length - shown
      if (backlog <= 0) {
        if (ended) {
          stop()
          finish?.(ids)
        }
        return
      }
      shown += Math.max(pace, Math.ceil(backlog / 8))
      // 不要停在代理对中间
      if (shown < full.length && /[\uD800-\uDBFF]/.test(full[shown - 1]!)) shown++
      try {
        render(full.slice(0, shown))
      } catch (e) {
        stop()
        ended = true
        fail?.(e)
      }
    }
    const start = () => {
      if (!timer && !left) {
        awareness.setLocalStateField('typing', true)
        timer = setInterval(tick, 40)
      }
    }
    return {
      get ids() {
        return ids
      },
      write(chunk) {
        if (ended) throw new Error('流已结束')
        full += chunk
        start()
      },
      end() {
        ended = true
        return new Promise((resolve, reject) => {
          finish = resolve
          fail = reject
          if (!timer) {
            if (shown < full.length) start()
            else resolve(ids)
          }
        })
      },
      abort() {
        ended = true
        stop()
        finish?.(ids)
      },
    }
  }

  const replyStream = (threadId: string): CommentStream => {
    const s = comments.stream(threadId)
    awareness.setLocalStateField('replying', threadId)
    const done = () => {
      if (!left && awareness.getLocalState()?.replying === threadId) awareness.setLocalStateField('replying', null)
    }
    return {
      id: s.id,
      write: s.write,
      end() {
        done()
        return s.end()
      },
      abort() {
        done()
        s.abort()
      },
    }
  }

  return {
    user,
    clientID: ydoc.clientID,
    read({ comments: withComments = false, ...options } = {}) {
      const md = blocks.read(options)
      if (!withComments) return md
      const extra = commentsToMarkdown(comments.list(), (id) => doc.getUser(id)?.name ?? id)
      return extra ? `${md.trimEnd()}\n\n${extra}\n` : md
    },
    comments,
    reply: (threadId, body) => comments.reply(threadId, body),
    replyStream,
    onMention: (cb) => doc.comments.onMention((e) => e.user.id === user.id && cb(e)),
    get: blocks.get,
    manual: blocks.manual,
    apply: (ops) => blocks.apply(ops, { origin: user.id }),
    stream,
    setCursor,
    leave() {
      if (left) return
      left = true
      removeAwarenessStates(awareness, [ydoc.clientID], 'leave')
      awareness.off('update', forward)
      doc.ydoc.off('update', fromMain)
      ydoc.off('update', toMain)
      awareness.destroy()
      ydoc.destroy()
    },
  }
}
