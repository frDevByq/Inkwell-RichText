import { createBlockId } from '@inkwell/core'
import { alignBlocks, type InkMarkdown } from '@inkwell/markdown'
import { Fragment, type Node as PMNode, type NodeType, type Schema } from '@tiptap/pm/model'
import { updateYFragment, yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { type BlockChange, diffBlocks } from './diff'
import { type InkwellDoc, registerClient, touchBlocks } from './doc'
import { diffText } from './textdiff'
import { type InkUser, type PeerKind, resolveUser } from './types'
import { findYBlock } from './ywalk'

/*
 * 文件同步（docs/02-协同存储方案.md）：`.md` 是工作副本，元数据留在 Yjs。
 * checkout 写出 `.md` 并记下基准快照；sync 从基准快照分叉，把「基准 → 当前文件」的差异施加在分叉上，
 * 再把分叉的 update 合并进主文档。CRDT 合并不会失败，期间别人的修改都会保留。
 */

/** 文本文件读写（Node 的 fs、浏览器的 FS Access 由宿主注入） */
export interface FileAdapter {
  /** 不存在返回 null；version 用于检测并发写（mtime+size 或哈希） */
  read(path: string): Promise<{ text: string; version: string } | null>
  /** expected 与当前版本不符时抛 FileConflict */
  write(path: string, text: string, expected?: string): Promise<{ version: string }>
}

export class FileConflict extends Error {
  constructor(readonly path: string) {
    super(`文件在同步期间被修改：${path}`)
    this.name = 'FileConflict'
  }
}

/** 一个工作副本的基准 */
export interface WorkingCopy {
  docId: string
  /** 绑定的身份：之后这个工作副本的推送都记在它名下 */
  as: InkUser & { kind?: PeerKind }
  /** 上次写出或同步时的 Yjs 快照（Y.encodeSnapshot）；主文档 gc: false，所以能从这里分叉 */
  snapshot: Uint8Array
  /** 当时文件的全文 */
  text: string
}

export interface BaseStore {
  get(path: string): Promise<WorkingCopy | null>
  set(path: string, w: WorkingCopy): Promise<void>
  delete(path: string): Promise<void>
  /** 全部工作副本（status 用，可选） */
  list?(): Promise<string[]>
}

export interface SyncIO {
  file: FileAdapter
  base: BaseStore
}

/** 解析与序列化需要的 schema 和转换器；必须与编辑器的扩展一致（含自定义元素） */
export interface SyncEnv {
  schema: Schema
  markdown: InkMarkdown
}

export interface RemoteChange extends BlockChange {
  /** 最后修改者（显示名） */
  by?: string
}

export interface Overlap {
  id: string
  /** 合并后的这一块 */
  merged: string
  /** 远端修改者 */
  by?: string
}

export interface SyncReport {
  docId: string
  /** 推送的修改 */
  pushed: BlockChange[]
  /** 基准之后别人做的修改 */
  remote: RemoteChange[]
  /** 两边改了同一块，需要复核 */
  overlaps: Overlap[]
  /** 是否重写了本地文件（是的话 Agent 要重新读取） */
  rewritten: boolean
  /** 基准丢失或无法解析，退化为以当前文档为基准 */
  baseLost?: boolean
  /** 新导入的文档 */
  imported?: boolean
}

export const SYNC_ORIGIN = Symbol('inkSync')

/* ------------------------------------------------------------------ */
/* frontmatter */

const FRONT = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/

/** 文件 frontmatter 里的 `inkwell: <docId>` */
export function readDocId(text: string): string | null {
  const fm = FRONT.exec(text)?.[1]
  return fm ? (/^inkwell:[ \t]*["']?([^\s"']+)["']?[ \t]*$/m.exec(fm)?.[1] ?? null) : null
}

/** 设置 frontmatter 里的 docId，其余字段保留 */
export function withDocId(frontmatter: string | undefined, docId: string): string {
  const line = `inkwell: ${docId}`
  if (!frontmatter?.trim()) return line
  return /^inkwell:.*$/m.test(frontmatter) ? frontmatter.replace(/^inkwell:.*$/m, line) : `${line}\n${frontmatter}`
}

/* ------------------------------------------------------------------ */
/* Y ↔ ProseMirror */

/** Y 文档里 schema 不认识的节点或样式：直接同步会把它们丢掉，所以拒绝 */
export function unknownTypes(fragment: Y.XmlFragment, schema: Schema): string[] {
  const out = new Set<string>()
  const visit = (t: Y.XmlFragment | Y.XmlElement) => {
    for (const c of t.toArray()) {
      if (c instanceof Y.XmlElement) {
        if (!schema.nodes[c.nodeName]) out.add(c.nodeName)
        visit(c)
      } else if (c instanceof Y.XmlText) {
        for (const d of c.toDelta() as { attributes?: Record<string, unknown> }[])
          for (const k of Object.keys(d.attributes ?? {})) {
            const name = k.split('--')[0]!
            if (!schema.marks[name]) out.add(name)
          }
      }
    }
  }
  visit(fragment)
  return [...out]
}

function toPM(fragment: Y.XmlFragment, schema: Schema): PMNode {
  const unknown = unknownTypes(fragment, schema)
  if (unknown.length) throw new Error(`文档里有当前配置不认识的元素：${unknown.join('、')}。请在 inkwell.config 里声明后再同步`)
  return yXmlFragmentToProseMirrorRootNode(fragment, schema)
}

/** 主文档当前内容 → Inkwell Markdown */
export function docText(doc: InkwellDoc, env: SyncEnv, frontmatter?: string): string {
  return env.markdown.serialize(toPM(doc.fragment, env.schema), { frontmatter })
}

/* ------------------------------------------------------------------ */
/* 目标文档：按块对齐，未变的块原样复用（保留 ID 与作者），修改的块沿用原 ID */

const hasId = (t: NodeType) => !!t.spec.attrs && 'id' in t.spec.attrs

const stripIds = (j: Record<string, unknown>): Record<string, unknown> => {
  const out: Record<string, unknown> = { ...j }
  if (j.attrs) {
    const { id: _id, ...rest } = j.attrs as Record<string, unknown>
    out.attrs = rest
  }
  if (Array.isArray(j.content)) out.content = (j.content as Record<string, unknown>[]).map(stripIds)
  return out
}

const keyOf = (n: PMNode) => JSON.stringify(stripIds(n.toJSON() as Record<string, unknown>))
const textOf = (n: PMNode) => n.textContent || JSON.stringify(stripIds({ attrs: n.attrs }).attrs)
const kids = (n: PMNode) => {
  const out: PMNode[] = []
  n.forEach((c) => out.push(c))
  return out
}
const container = (n: PMNode) => !n.isTextblock && !n.isLeaf && !n.isAtom

interface Build {
  used: Set<string>
  touched: Set<string>
  /** 原地修改的文本块：先在 Y 上做字符级差异 */
  edits: { id: string; before: PMNode; after: PMNode }[]
}

function newId(b: Build): string {
  let id = createBlockId()
  while (b.used.has(id)) id = createBlockId()
  b.used.add(id)
  return id
}

function collectIds(n: PMNode, used: Set<string>) {
  n.descendants((c) => {
    if (typeof c.attrs.id === 'string') used.add(c.attrs.id)
  })
  if (typeof n.attrs.id === 'string') used.add(n.attrs.id)
}

/** 新块：所有带 ID 的节点分配新 ID */
function fresh(n: PMNode, b: Build): PMNode {
  if (n.isText) return n
  let attrs = n.attrs
  if (hasId(n.type)) {
    const id = newId(b)
    b.touched.add(id)
    attrs = { ...n.attrs, id }
  }
  const content = n.isTextblock || n.isLeaf ? n.content : Fragment.from(kids(n).map((c) => fresh(c, b)))
  return n.type.create(attrs, content, n.marks)
}

function merge(o: PMNode, n: PMNode, b: Build): PMNode {
  let id: string | undefined
  if (hasId(n.type)) {
    const old = o.attrs.id
    id = typeof old === 'string' && !b.used.has(old) ? old : newId(b)
    b.used.add(id)
  }
  let content: Fragment
  if (o.type === n.type && container(n) && container(o)) {
    content = Fragment.from(rebuild(kids(o), kids(n), b))
    if (id && keyOf(o.type.create({ ...o.attrs }, Fragment.empty)) !== keyOf(n.type.create({ ...n.attrs }, Fragment.empty))) b.touched.add(id)
  } else {
    content = n.isTextblock || n.isLeaf ? n.content : Fragment.from(kids(n).map((c) => fresh(c, b)))
    if (id) b.touched.add(id)
    if (id && id === o.attrs.id && o.isTextblock && n.isTextblock) b.edits.push({ id, before: o, after: n })
  }
  return n.type.create(id ? { ...n.attrs, id } : n.attrs, content, n.marks)
}

function rebuild(olds: PMNode[], news: PMNode[], b: Build): PMNode[] {
  const item = (n: PMNode) => ({ key: keyOf(n), text: textOf(n), type: n.type.name })
  const al = alignBlocks(olds.map(item), news.map(item))
  const byB = new Map(al.pairs.map((p) => [p.b, p]))
  // 原样复用的块先占住 ID
  for (const p of al.pairs) if (p.same) collectIds(olds[p.a]!, b.used)
  return news.map((n, j) => {
    const p = byB.get(j)
    if (!p) return fresh(n, b)
    if (p.same) return olds[p.a]!
    return merge(olds[p.a]!, n, b)
  })
}

/** 只含文字（没有行内原子、换行）的文本块，可以在 Y.XmlText 上直接做字符级差异 */
const plainText = (n: PMNode) => {
  let ok = true
  n.forEach((c) => {
    if (!c.isText) ok = false
  })
  return ok
}

function applyCharEdits(fragment: Y.XmlFragment, edits: Build['edits']) {
  for (const { id, before, after } of edits) {
    if (!plainText(before) || !plainText(after)) continue
    const el = findYBlock(fragment, id)
    const kids = el?.toArray() ?? []
    if (kids.length !== 1 || !(kids[0] instanceof Y.XmlText)) continue
    const yt = kids[0]
    const cur = (yt.toDelta() as { insert: unknown }[]).map((d) => (typeof d.insert === 'string' ? d.insert : '￼')).join('')
    if (cur !== before.textContent) continue
    // 从后往前施加，前面的下标不受影响；新文字的样式由随后的 updateYFragment 校正
    for (const e of diffText(cur, after.textContent).reverse()) {
      if (e.del) yt.delete(e.at, e.del)
      if (e.ins) yt.insert(e.at, e.ins)
    }
  }
}

/* ------------------------------------------------------------------ */

const sameOrNewer = (sv: Map<number, number>, than: Map<number, number>) => {
  for (const [c, clock] of than) if ((sv.get(c) ?? 0) < clock) return false
  return true
}

/** 从快照分叉：结构保持原 ID，所以分叉上的修改能与主文档合并 */
function forkAt(doc: InkwellDoc, snapshot: Uint8Array | null): { fork: Y.Doc; baseLost: boolean } {
  const fork = new Y.Doc({ gc: false })
  if (snapshot) {
    try {
      const snap = Y.decodeSnapshot(snapshot)
      if (sameOrNewer(Y.decodeStateVector(Y.encodeStateVector(doc.ydoc)), snap.sv)) {
        const past = Y.createDocFromSnapshot(doc.ydoc, snap)
        Y.applyUpdate(fork, Y.encodeStateAsUpdate(past))
        past.destroy()
        return { fork, baseLost: false }
      }
    } catch {
      // 落到下面：以当前文档为基准
    }
  }
  Y.applyUpdate(fork, Y.encodeStateAsUpdate(doc.ydoc))
  return { fork, baseLost: !!snapshot }
}

const blockMd = (node: PMNode, env: SyncEnv) => env.markdown.serialize(env.schema.topNodeType.create(null, node)).trimEnd()

const changed = (cs: BlockChange[]) => cs.filter((c) => c.type !== 'same')

interface PushResult {
  pushed: BlockChange[]
  remote: RemoteChange[]
  overlaps: Overlap[]
  fork: Y.Doc
  baseLost: boolean
}

/** 把「基准 → text」的差异作为 user 的修改合并进主文档 */
function push(doc: InkwellDoc, text: string | null, snapshot: Uint8Array | null, user: InkUser & { kind?: PeerKind }, env: SyncEnv): PushResult {
  const { schema, markdown } = env
  const { fork, baseLost } = forkAt(doc, snapshot)
  const frag = fork.getXmlFragment('content')
  const base = toPM(frag, schema)
  const main = toPM(doc.fragment, schema)

  const userName = (id: string | undefined) => (id ? (doc.getUser(id)?.name ?? id) : undefined)
  const remote: RemoteChange[] = changed(diffBlocks(base, main, markdown)).map((c) => ({
    ...c,
    by: userName(doc.blockMeta(c.id)?.updatedBy),
  }))

  let pushed: BlockChange[] = []
  if (text != null) {
    const next = schema.nodeFromJSON(markdown.parse(text).doc)
    const b: Build = { used: new Set(), touched: new Set(), edits: [] }
    const target = schema.topNodeType.create(base.attrs, Fragment.from(rebuild(kids(base), kids(next), b)))
    target.check()
    pushed = changed(diffBlocks(base, target, markdown))
    if (pushed.length) {
      const resolved = resolveUser(user, user.kind ?? 'agent')
      // 别人期间也改过，或者很久没留版本：合并前留一个版本，方便复核和回退
      const last = doc.versions.list()[0]
      if (remote.length || !last || Date.now() - last.at > 10 * 60_000)
        doc.versions.create({ auto: true, label: `${resolved.name} 同步前`, by: resolved.id })
      const sv = Y.encodeStateVector(fork)
      registerClient(fork, resolved)
      fork.transact(() => {
        applyCharEdits(frag, b.edits)
        updateYFragment(fork, frag, target, { mapping: new Map(), isOMark: new Map() })
        touchBlocks(fork, b.touched, resolved.id)
      })
      doc.applyUpdate(Y.encodeStateAsUpdate(fork, sv), SYNC_ORIGIN)
    }
  }

  const overlaps: Overlap[] = []
  if (pushed.length && remote.length) {
    const final = toPM(doc.fragment, schema)
    const byId = new Map<string, PMNode>()
    final.forEach((n) => typeof n.attrs.id === 'string' && byId.set(n.attrs.id, n))
    const mine = new Map(pushed.map((c) => [c.id, c]))
    for (const r of remote) {
      const m = mine.get(r.id)
      if (!m || (m.type === 'removed' && r.type === 'removed')) continue
      const node = byId.get(r.id)
      overlaps.push({ id: r.id, merged: node ? blockMd(node, env) : '（已删除）', by: r.by })
    }
  }
  return { pushed, remote, overlaps, fork, baseLost }
}

/* ------------------------------------------------------------------ */

export interface CheckoutOptions {
  /** 文件已存在时覆盖 */
  force?: boolean
  /** 写入的 frontmatter（会加上 `inkwell: <docId>`） */
  frontmatter?: string
}

/** 写出 `.md` 工作副本，记下基准快照并绑定身份 */
export async function checkout(
  doc: InkwellDoc,
  path: string,
  as: InkUser & { kind?: PeerKind },
  io: SyncIO,
  env: SyncEnv,
  { force = false, frontmatter }: CheckoutOptions = {},
): Promise<{ text: string }> {
  await doc.whenLoaded
  const cur = await io.file.read(path)
  if (cur && !force) {
    const id = readDocId(cur.text)
    if (id !== doc.id) throw new Error(`${path} 已存在${id ? `，属于文档 ${id}` : ''}；加 --force 覆盖`)
  }
  const text = docText(doc, env, withDocId(frontmatter ?? (cur ? markdownFront(cur.text, env) : undefined), doc.id))
  await io.file.write(path, text)
  await io.base.set(path, { docId: doc.id, as, snapshot: Y.encodeSnapshot(Y.snapshot(doc.ydoc)), text })
  return { text }
}

const markdownFront = (text: string, env: SyncEnv) => env.markdown.parse(text).frontmatter

/**
 * 导入没有 `inkwell:` frontmatter 的 `.md`：内容作为 as 的修改写进（空的）文档，再回写 frontmatter。
 */
export async function importFile(doc: InkwellDoc, path: string, as: InkUser & { kind?: PeerKind }, io: SyncIO, env: SyncEnv): Promise<SyncReport> {
  await doc.whenLoaded
  const cur = await io.file.read(path)
  if (!cur) throw new Error(`找不到文件：${path}`)
  const { pushed } = push(doc, cur.text, null, as, env)
  await checkout(doc, path, as, io, env, { force: true, frontmatter: markdownFront(cur.text, env) })
  return { docId: doc.id, pushed, remote: [], overlaps: [], rewritten: true, imported: true }
}

export interface SyncOptions {
  /** 远端有变化时重写本地文件，默认 true；false 只推送 */
  pull?: boolean
  /** 本次推送记在谁名下，默认 checkout 绑定的身份 */
  as?: InkUser & { kind?: PeerKind }
}

/**
 * 推送、合并、按需拉取：
 * 1. 文件与基准相同则只拉取；
 * 2. 否则从基准快照分叉，施加「基准 → 当前文件」的差异（块对齐 + 块内字符级差异），合并进主文档；
 * 3. 基准之后别人改过且 pull：用合并结果重写文件，更新基准。
 */
export async function sync(doc: InkwellDoc, path: string, io: SyncIO, env: SyncEnv, { pull = true, as }: SyncOptions = {}): Promise<SyncReport> {
  await doc.whenLoaded
  const cur = await io.file.read(path)
  if (!cur) throw new Error(`找不到文件：${path}`)
  const id = readDocId(cur.text)
  let wc = await io.base.get(path)
  if (id && id !== doc.id) throw new Error(`${path} 属于文档 ${id}，不是 ${doc.id}`)
  if (wc && wc.docId !== doc.id) throw new Error(`${path} 的基准属于文档 ${wc.docId}`)
  const user = as ?? wc?.as
  if (!user) throw new Error(`${path} 没有绑定身份：先 checkout，或指定 --as`)

  const hadBase = !!wc
  const local = !wc || cur.text !== wc.text
  const { pushed, remote, overlaps, fork, baseLost } = push(doc, local ? cur.text : null, wc?.snapshot ?? null, user, env)

  let rewritten = false
  let text = cur.text
  let snapshot = Y.encodeSnapshot(Y.snapshot(fork))
  if (remote.length && pull) {
    const next = docText(doc, env, withDocId(markdownFront(cur.text, env), doc.id))
    try {
      await io.file.write(path, next, cur.version)
      rewritten = true
      text = next
      snapshot = Y.encodeSnapshot(Y.snapshot(doc.ydoc))
    } catch (e) {
      // 同步期间文件又被改了：本次不改写，基准停在推送后的状态，下次 sync 继续
      if (!(e instanceof FileConflict)) throw e
    }
  }
  fork.destroy()
  wc = { docId: doc.id, as: wc?.as ?? user, snapshot, text }
  await io.base.set(path, wc)
  return { docId: doc.id, pushed, remote, overlaps, rewritten, ...(baseLost || !hadBase ? { baseLost: true } : {}) }
}

export interface WorkingCopyStatus {
  path: string
  docId: string
  /** 文件相对基准有未推送的修改 */
  local: boolean
  /** 基准之后文档被别人改过 */
  remote: boolean
  missing?: boolean
}

/** 工作副本状态（不改任何东西） */
export async function status(doc: InkwellDoc, path: string, io: SyncIO, env: SyncEnv): Promise<WorkingCopyStatus> {
  await doc.whenLoaded
  const wc = await io.base.get(path)
  if (!wc) throw new Error(`${path} 不是工作副本`)
  const cur = await io.file.read(path)
  const { fork } = forkAt(doc, wc.snapshot)
  const remote = keyOf(toPM(fork.getXmlFragment('content'), env.schema)) !== keyOf(toPM(doc.fragment, env.schema))
  fork.destroy()
  return { path, docId: wc.docId, local: !!cur && cur.text !== wc.text, remote, ...(cur ? {} : { missing: true }) }
}

/* ------------------------------------------------------------------ */

const kindLabel: Record<BlockChange['type'], string> = { added: '新增', removed: '删除', changed: '修改', same: '' }

const clip = (s: string | undefined, n = 60) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n)}…` : t
}

/** 给 Agent 看的同步报告 */
export function formatSyncReport(r: SyncReport): string {
  const lines: string[] = []
  if (r.imported) lines.push(`已导入为新文档 ${r.docId}`)
  if (r.baseLost) lines.push('基准丢失，已按当前文档对齐')
  if (r.pushed.length) {
    lines.push(`已推送 ${r.pushed.length} 处：`)
    for (const c of r.pushed) lines.push(`  ${kindLabel[c.type]} ${c.id}  ${clip(c.after ?? c.before)}`)
  } else if (!r.imported) lines.push('本地没有修改')
  if (r.remote.length) {
    lines.push(`期间别人的修改 ${r.remote.length} 处：`)
    for (const c of r.remote) lines.push(`  ${kindLabel[c.type]} ${c.id}${c.by ? `（${c.by}）` : ''}  ${clip(c.after ?? c.before)}`)
  }
  for (const o of r.overlaps) lines.push(`重叠：${o.id} 你和${o.by ?? '别人'}都改了，合并结果：「${clip(o.merged, 120)}」——请复核`)
  if (r.rewritten) lines.push('本地文件已更新，继续编辑前请重新读取')
  return lines.join('\n')
}
