import type { JSONContent } from '@tiptap/core'
import type { Node as PMNode, Schema } from '@tiptap/pm/model'
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { type CommentsApi, createComments } from './comments'
import type { PersistenceAdapter } from './persistence'
import type { Transport } from './transport'
import {
  type BlockMeta,
  type ClientInfo,
  type InkUser,
  type Peer,
  type PeerKind,
  type PresenceState,
  type ResolvedUser,
  resolveUser,
} from './types'

export interface InkwellDocOptions {
  /** 文档 ID：持久化与传输的键 */
  id: string
  persistence?: PersistenceAdapter
  transports?: Transport[]
  /** 当前用户；也可以之后用 setUser / Root 的 user prop 设置 */
  user?: InkUser
  /** 自动版本快照：编辑后距上一个版本超过 interval（ms）时创建；false 关闭。默认 10 分钟 */
  autoVersion?: { interval?: number } | false
  /** 载入后把当前用户登记进身份表，默认 true；命令行等只读或自行登记的场景关闭，避免每次运行都留下会话记录 */
  register?: boolean
}

export interface Version {
  id: string
  at: number
  /** 用户 ID */
  by: string
  label?: string
  /** 自动创建（定时、Agent 写入前、恢复前） */
  auto: boolean
}

interface VersionRecord extends Version {
  hash: string
  snap: Uint8Array
}

export interface VersionsApi {
  /** 新的在前 */
  list(): Version[]
  /** 创建版本；内容与上一个版本相同时返回 null */
  create(options?: { label?: string; auto?: boolean; by?: string }): Version | null
  remove(id: string): void
  /** 版本时刻的文档内容 */
  content(id: string, schema: Schema): PMNode | null
}

/** 远端修改的来源标记（持久化、种子） */
export const PERSISTENCE_ORIGIN = Symbol('inkPersistence')
export const SEED_ORIGIN = Symbol('inkSeed')
export const META_ORIGIN = Symbol('inkMeta')

const now = () => Date.now()
const rid = () => Math.random().toString(36).slice(2, 10)

function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/* ------------------------------------------------------------------ */
/* 写入身份表与块 meta：主文档与 Agent 文档共用，写进谁的 Y.Doc 就记在谁名下 */

export function registerClient(ydoc: Y.Doc, user: ResolvedUser): void {
  ydoc.transact(() => {
    const users = ydoc.getMap<ResolvedUser>('users')
    const prev = users.get(user.id)
    if (!prev || JSON.stringify(prev) !== JSON.stringify(user)) users.set(user.id, user)
    const clients = ydoc.getMap<ClientInfo>('clients')
    const key = String(ydoc.clientID)
    const c = clients.get(key)
    if (!c || c.user !== user.id) clients.set(key, { user: user.id, start: c?.start ?? now(), last: now() })
  }, META_ORIGIN)
}

/** 会话最后写入时间：每分钟最多更新一次，避免每次按键都留下墓碑 */
export function touchClient(ydoc: Y.Doc): void {
  const clients = ydoc.getMap<ClientInfo>('clients')
  const key = String(ydoc.clientID)
  const c = clients.get(key)
  if (c && now() - c.last > 60_000) ydoc.transact(() => clients.set(key, { ...c, last: now() }), META_ORIGIN)
}

/** 记录块的作者与时间；同一作者一分钟内的连续修改只记一次 */
export function touchBlocks(ydoc: Y.Doc, ids: Iterable<string>, userId: string): void {
  const blocks = ydoc.getMap<BlockMeta>('blocks')
  const t = now()
  const writes: [string, BlockMeta][] = []
  for (const id of ids) {
    const cur = blocks.get(id)
    if (cur && cur.updatedBy === userId && t - cur.updatedAt < 60_000) continue
    writes.push([
      id,
      cur ? { ...cur, updatedBy: userId, updatedAt: t } : { createdBy: userId, createdAt: t, updatedBy: userId, updatedAt: t },
    ])
  }
  if (writes.length) ydoc.transact(() => writes.forEach(([id, m]) => blocks.set(id, m)), META_ORIGIN)
}

/* ------------------------------------------------------------------ */

/**
 * 一篇协作文档：Y.Doc + awareness + 持久化 / 传输适配器 + 身份表 + 版本快照。
 * 与编辑器解耦：编辑器、进程内 Agent、其他标签页都是它的对等端。
 */
export class InkwellDoc {
  readonly id: string
  /** gc 关闭：版本快照需要保留已删除内容 */
  readonly ydoc = new Y.Doc({ gc: false })
  readonly fragment: Y.XmlFragment
  readonly awareness: Awareness
  /** 持久化数据载入完成（没有持久化时立即完成） */
  readonly whenLoaded: Promise<void>
  readonly versions: VersionsApi
  /** 评论与批注（存在 Y 文档里，随持久化和协作同步） */
  readonly comments: CommentsApi
  user: ResolvedUser

  private disconnects: (() => void)[] = []
  private listeners = new Set<() => void>()
  private notifyQueued = false
  private destroyed = false
  private versionTimer: ReturnType<typeof setTimeout> | undefined
  private dirty = false
  private readonly register: boolean

  constructor({ id, persistence, transports = [], user, autoVersion = {}, register = true }: InkwellDocOptions) {
    this.id = id
    this.register = register
    this.fragment = this.ydoc.getXmlFragment('content')
    this.awareness = new Awareness(this.ydoc)
    this.user = resolveUser(user ?? { id: `u_${rid()}`, name: '我' }, 'human')
    this.awareness.setLocalState({ user: this.user, cursor: null } satisfies PresenceState)
    this.versions = this.createVersions()
    this.comments = createComments(this.ydoc, () => this.user, () => this.users(), META_ORIGIN)

    // 本地写入（编辑器、本文档上的 API）更新会话时间
    this.ydoc.on('update', (_u: Uint8Array, _o: unknown, _d: Y.Doc, tr: Y.Transaction) => {
      if (tr.local && tr.origin !== META_ORIGIN) touchClient(this.ydoc)
      this.notify()
    })
    this.awareness.on('change', () => this.notify())

    const interval = autoVersion === false ? 0 : (autoVersion.interval ?? 10 * 60_000)
    if (interval > 0) {
      this.fragment.observeDeep((_e, tr) => {
        if (!tr.local || tr.origin === SEED_ORIGIN) return
        this.dirty = true
        clearTimeout(this.versionTimer)
        this.versionTimer = setTimeout(() => this.autoVersion(interval), 2000)
      })
    }

    this.whenLoaded = this.load(persistence, transports)
  }

  private async load(persistence: PersistenceAdapter | undefined, transports: Transport[]): Promise<void> {
    const id = this.id
    if (persistence) {
      const data = await persistence.load(id).catch((e) => {
        console.error('[inkwell] 读取持久化数据失败', e)
        return null
      })
      if (data && !this.destroyed) {
        this.ydoc.transact(() => {
          // 载入前编辑器可能已写入一个空的占位段落：有持久化内容时去掉它，避免文首多出空行
          const kids = this.fragment.toArray()
          if (kids.length && kids.every((c) => c instanceof Y.XmlElement && c.length === 0)) this.fragment.delete(0, kids.length)
          Y.applyUpdate(this.ydoc, data, PERSISTENCE_ORIGIN)
        }, PERSISTENCE_ORIGIN)
      }
      const save = (u: Uint8Array, origin: unknown) => {
        if (origin !== PERSISTENCE_ORIGIN) persistence.save(id, u).catch((e) => console.error('[inkwell] 保存失败', e))
      }
      this.ydoc.on('update', save)
      this.disconnects.push(() => this.ydoc.off('update', save))
      // 载入完成前的修改补存一次
      persistence.save(id, Y.encodeStateAsUpdate(this.ydoc)).catch(() => {})
    }
    if (this.destroyed) return
    if (this.register) registerClient(this.ydoc, this.user)
    for (const t of transports) this.disconnects.push(t.connect({ docId: id, doc: this.ydoc, awareness: this.awareness }))
  }

  /** 设置当前用户：身份表 + awareness */
  setUser(user: InkUser, kind: PeerKind = 'human'): void {
    const next = resolveUser(user, kind)
    if (JSON.stringify(next) === JSON.stringify(this.user)) return
    this.user = next
    this.awareness.setLocalStateField('user', next)
    registerClient(this.ydoc, next)
  }

  /** 身份表里的用户 */
  getUser(id: string): ResolvedUser | null {
    return this.ydoc.getMap<ResolvedUser>('users').get(id) ?? null
  }

  /** 身份表里的全部用户（真人与 Agent） */
  users(): ResolvedUser[] {
    return [...this.ydoc.getMap<ResolvedUser>('users').values()]
  }

  /** Yjs clientID（一次编辑会话）→ 用户与会话时间 */
  clientInfo(clientID: number): { user: ResolvedUser; client: ClientInfo } | null {
    const client = this.ydoc.getMap<ClientInfo>('clients').get(String(clientID))
    const user = client && this.getUser(client.user)
    return user ? { user, client } : null
  }

  blockMeta(id: string): BlockMeta | null {
    return this.ydoc.getMap<BlockMeta>('blocks').get(id) ?? null
  }

  touchBlocks(ids: Iterable<string>, userId = this.user.id): void {
    touchBlocks(this.ydoc, ids, userId)
  }

  /** 在线的对等端（含自己与进程内 Agent） */
  peers(): Peer[] {
    const out: Peer[] = []
    this.awareness.getStates().forEach((s, clientID) => {
      const st = s as Partial<PresenceState>
      if (st.user) out.push({ ...(st as PresenceState), clientID, self: clientID === this.ydoc.clientID })
    })
    return out
  }

  /** 文档、身份表、awareness 任何变化（同一帧合并） */
  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private notify() {
    if (this.notifyQueued) return
    this.notifyQueued = true
    queueMicrotask(() => {
      this.notifyQueued = false
      for (const l of this.listeners) l()
    })
  }

  /** 接收进程内对等端的 update */
  applyUpdate(update: Uint8Array, origin: unknown): void {
    Y.applyUpdate(this.ydoc, update, origin)
  }

  /** 创建后再接入传输（例如用户选了文件夹之后）；载入完成后才连接。返回断开函数 */
  connect(transport: Transport): () => void {
    let off: (() => void) | null = null
    let cancelled = false
    void this.whenLoaded.then(() => {
      if (cancelled || this.destroyed) return
      off = transport.connect({ docId: this.id, doc: this.ydoc, awareness: this.awareness })
      this.disconnects.push(off)
    })
    return () => {
      cancelled = true
      if (!off) return
      off()
      this.disconnects = this.disconnects.filter((d) => d !== off)
      off = null
    }
  }

  /**
   * 首次载入的初始内容：载入持久化数据后文档仍为空才写入。
   * 内容由固定的 clientID（取内容哈希）生成，多个标签页同时初始化时 Yjs 会把它们识别为同一份，不会重复。
   */
  async seed(json: JSONContent, schema: Schema): Promise<void> {
    await this.whenLoaded
    if (this.destroyed) return
    // 编辑器挂载时可能已写入一个空的占位段落：只有空文本块也算空文档
    const blank = this.fragment
      .toArray()
      .every((c) => c instanceof Y.XmlElement && !!schema.nodes[c.nodeName]?.isTextblock && c.length === 0)
    if (!blank) return
    const key = JSON.stringify(json)
    const h = hashString(key)
    // 块 ID 也要确定
    let n = 0
    const withIds = (node: JSONContent): JSONContent => {
      const type = node.type ? schema.nodes[node.type] : undefined
      const attrs = type?.spec.attrs && 'id' in type.spec.attrs && !node.attrs?.id
        ? { ...node.attrs, id: `b_${(hashString(`${h}:${n++}`) % 36 ** 8).toString(36).padStart(8, '0')}` }
        : node.attrs
      return { ...node, ...(attrs ? { attrs } : {}), ...(node.content ? { content: node.content.map(withIds) } : {}) }
    }
    const tmp = new Y.Doc({ gc: false })
    tmp.clientID = h || 1
    prosemirrorJSONToYXmlFragment(schema, withIds(json), tmp.getXmlFragment('content'))
    const update = Y.encodeStateAsUpdate(tmp)
    tmp.destroy()
    this.ydoc.transact(() => {
      if (this.fragment.length) this.fragment.delete(0, this.fragment.length)
      Y.applyUpdate(this.ydoc, update, SEED_ORIGIN)
    }, SEED_ORIGIN)
  }

  private autoVersion(interval: number) {
    if (!this.dirty || this.destroyed) return
    const last = this.versions.list()[0]
    if (last && now() - last.at < interval) return
    this.dirty = false
    this.versions.create({ auto: true, label: last ? undefined : '初始版本' })
  }

  private createVersions(): VersionsApi {
    const arr = this.ydoc.getArray<VersionRecord>('versions')
    const strip = ({ snap: _s, hash: _h, ...v }: VersionRecord): Version => v
    const find = (id: string) => arr.toArray().find((v) => v.id === id)
    return {
      list: () => arr.toArray().map(strip).reverse(),
      create: ({ label, auto = false, by = this.user.id } = {}) => {
        const hash = String(hashString(this.fragment.toString()))
        const last = arr.length ? arr.get(arr.length - 1) : null
        if (last && last.hash === hash) {
          // 内容没变：手动命名的保存覆盖到最近的自动版本上；自动创建则不重复留版本
          if (auto || !label || !last.auto) return null
          const named = { ...last, label, auto: false }
          this.ydoc.transact(() => {
            arr.delete(arr.length - 1)
            arr.push([named])
          }, META_ORIGIN)
          return strip(named)
        }
        const rec: VersionRecord = {
          id: `v_${rid()}`,
          at: now(),
          by,
          ...(label ? { label } : {}),
          auto,
          hash,
          snap: Y.encodeSnapshot(Y.snapshot(this.ydoc)),
        }
        this.ydoc.transact(() => arr.push([rec]), META_ORIGIN)
        return strip(rec)
      },
      remove: (id) => {
        const i = arr.toArray().findIndex((v) => v.id === id)
        if (i >= 0) this.ydoc.transact(() => arr.delete(i), META_ORIGIN)
      },
      content: (id, schema) => {
        const rec = find(id)
        if (!rec) return null
        const past = Y.createDocFromSnapshot(this.ydoc, Y.decodeSnapshot(rec.snap))
        const node = yXmlFragmentToProseMirrorRootNode(past.getXmlFragment('content'), schema)
        past.destroy()
        return node
      },
    }
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    clearTimeout(this.versionTimer)
    for (const d of this.disconnects.splice(0)) d()
    this.awareness.destroy()
    this.ydoc.destroy()
    this.listeners.clear()
  }
}

export function createInkwellDoc(options: InkwellDocOptions): InkwellDoc {
  return new InkwellDoc(options)
}
