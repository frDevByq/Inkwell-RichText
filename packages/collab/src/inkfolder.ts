import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as Y from 'yjs'
import type { PersistenceAdapter } from './persistence'
import type { Transport } from './transport'

/*
 * `.ink`：Yjs update 的追加日志（varUint 长度前缀 + update）。
 * 每个写入方只追加自己的文件 `<dir>/<writer>.ink`，读取方合并目录下所有文件：
 * - 浏览器 FS Access 写文件是「复制、修改、替换」，多方追加同一个文件会互相覆盖，分开写就没有竞争；
 * - git 合并时各写入方的文件互不冲突，不需要专门的合并驱动。
 */

/** 文件存取（Node fs、浏览器 FS Access 由宿主注入）。路径用 `/` 分隔，相对工作区根目录 */
export interface InkStoreIO {
  /** 目录下的文件及大小；目录不存在返回 [] */
  list(dir: string): Promise<{ name: string; size: number }[]>
  /** 从 offset 读到文件末尾 */
  read(path: string, offset?: number): Promise<Uint8Array>
  /** 追加（目录不存在时创建） */
  append(path: string, data: Uint8Array): Promise<void>
  /** 整体替换（压缩自己的日志时用） */
  write(path: string, data: Uint8Array): Promise<void>
}

export interface InkStoreOptions {
  io: InkStoreIO
  /** 写入方标识（文件名）：每台设备 / 每个程序一个，不要与别人重复 */
  writer: string
  /** 文档所在目录，默认 `.inkwell/docs/<docId>` */
  dir?: (docId: string) => string
  /** 自己的日志超过这么多条时压缩成一条，默认 200 */
  compactAfter?: number
}

export function encodeRecord(update: Uint8Array): Uint8Array {
  const e = encoding.createEncoder()
  encoding.writeVarUint8Array(e, update)
  return encoding.toUint8Array(e)
}

/** 解出完整的记录；末尾不完整的部分（对方正在写）留到下次 */
export function decodeRecords(data: Uint8Array): { updates: Uint8Array[]; used: number } {
  const updates: Uint8Array[] = []
  const d = decoding.createDecoder(data)
  let used = 0
  while (decoding.hasContent(d)) {
    try {
      const u = decoding.readVarUint8Array(d)
      if (d.pos > data.length) break
      updates.push(u)
      used = d.pos
    } catch {
      break
    }
  }
  return { updates, used }
}

const defaultDir = (docId: string) => `.inkwell/docs/${docId}`
const EXT = '.ink'

class InkStore {
  /** 每个文件已读到的位置 */
  readonly offsets = new Map<string, number>()
  ownRecords = 0
  constructor(
    readonly opts: Required<Pick<InkStoreOptions, 'io' | 'writer' | 'dir' | 'compactAfter'>>,
    readonly docId: string,
  ) {}

  get dir() {
    return this.opts.dir(this.docId)
  }
  get own() {
    return `${this.opts.writer}${EXT}`
  }

  /** 读取所有文件的新增部分 */
  async readNew({ includeOwn = false } = {}): Promise<Uint8Array[]> {
    const { io } = this.opts
    const out: Uint8Array[] = []
    for (const f of await io.list(this.dir)) {
      if (!f.name.endsWith(EXT) || (!includeOwn && f.name === this.own)) continue
      let from = this.offsets.get(f.name) ?? 0
      // 文件变小：对方压缩过，从头再读（重复的 update 对 Yjs 无害）
      if (f.size < from) from = 0
      if (f.size === from) continue
      const data = await io.read(`${this.dir}/${f.name}`, from)
      const { updates, used } = decodeRecords(data)
      this.offsets.set(f.name, from + used)
      if (f.name === this.own) this.ownRecords += updates.length
      out.push(...updates)
    }
    return out
  }

  async append(update: Uint8Array): Promise<void> {
    const rec = encodeRecord(update)
    await this.opts.io.append(`${this.dir}/${this.own}`, rec)
    this.offsets.set(this.own, (this.offsets.get(this.own) ?? 0) + rec.length)
    this.ownRecords++
  }

  /** 自己的日志压缩成一条 */
  async compact(): Promise<void> {
    if (this.ownRecords <= this.opts.compactAfter) return
    const path = `${this.dir}/${this.own}`
    const { updates } = decodeRecords(await this.opts.io.read(path, 0))
    if (updates.length <= 1) return
    const rec = encodeRecord(Y.mergeUpdates(updates))
    await this.opts.io.write(path, rec)
    this.offsets.set(this.own, rec.length)
    this.ownRecords = 1
  }
}

const resolve = (o: InkStoreOptions) => ({ io: o.io, writer: o.writer, dir: o.dir ?? defaultDir, compactAfter: o.compactAfter ?? 200 })

export interface InkFolderPersistence extends PersistenceAdapter {
  /** 等待所有写入完成（命令行程序退出前调用） */
  flush(): Promise<void>
}

/**
 * `.ink` 日志作为持久化（命令行、桌面端）：载入时合并目录下所有写入方的日志，保存时追加到自己的文件。
 */
export function inkFolderPersistence(options: InkStoreOptions): InkFolderPersistence {
  const o = resolve(options)
  const stores = new Map<string, InkStore>()
  const store = (id: string) => {
    let s = stores.get(id)
    if (!s) stores.set(id, (s = new InkStore(o, id)))
    return s
  }
  let queue: Promise<void> = Promise.resolve()
  const enqueue = (f: () => Promise<void>) => {
    const p = queue.then(f)
    queue = p.catch(() => {})
    return p
  }
  return {
    async load(id) {
      // 每次载入都从头读（同一个适配器可能被多个文档实例使用）
      const s = new InkStore(o, id)
      stores.set(id, s)
      const updates = await s.readNew({ includeOwn: true })
      await enqueue(() => s.compact())
      return updates.length ? Y.mergeUpdates(updates) : null
    },
    save(id, update) {
      return enqueue(() => store(id).append(update))
    },
    flush: () => queue,
  }
}

export interface InkFolderTransportOptions extends InkStoreOptions {
  /** 轮询别人日志的间隔（ms），默认 1000 */
  poll?: number
  /** 本地修改空闲多久后落盘（ms），默认 1000 */
  idle?: number
  /** 最长多久必须落盘一次（ms），默认 10000（浏览器每次写都会复制整个文件，不宜太频繁） */
  maxDelay?: number
}

/**
 * `.ink` 日志作为传输（浏览器 FS Access）：连接时读入所有日志并补写文件夹里缺的部分；
 * 之后轮询别人的日志只读新增的尾部，本地修改合并后批量追加到自己的文件。
 * 与 IndexedDB 持久化一起用：IndexedDB 是本机缓存与预写日志，文件夹是与命令行、其他设备共享的那份。
 */
export function inkFolderTransport(options: InkFolderTransportOptions): Transport {
  const o = resolve(options)
  const { poll = 1000, idle = 1000, maxDelay = 10_000 } = options
  return {
    connect({ docId, doc }) {
      const s = new InkStore(o, docId)
      const origin = { transport: 'inkFolder' }
      let closed = false
      let pending: Uint8Array[] = []
      let idleTimer: ReturnType<typeof setTimeout> | undefined
      let maxTimer: ReturnType<typeof setTimeout> | undefined
      let chain: Promise<void> = Promise.resolve()
      const serial = (f: () => Promise<void>) => {
        chain = chain.then(f).catch((e) => console.error('[inkwell] 文件夹同步失败', e))
        return chain
      }

      const flush = () => {
        clearTimeout(idleTimer)
        clearTimeout(maxTimer)
        maxTimer = undefined
        if (!pending.length) return chain
        const batch = pending
        pending = []
        return serial(async () => {
          await s.append(Y.mergeUpdates(batch))
          await s.compact()
        })
      }
      const onUpdate = (u: Uint8Array, o2: unknown) => {
        if (o2 === origin || closed) return
        pending.push(u)
        clearTimeout(idleTimer)
        idleTimer = setTimeout(flush, idle)
        maxTimer ??= setTimeout(flush, maxDelay)
      }
      const pull = () =>
        serial(async () => {
          if (closed) return
          const updates = await s.readNew()
          if (updates.length && !closed) Y.applyUpdate(doc, Y.mergeUpdates(updates), origin)
        })

      let timer: ReturnType<typeof setInterval> | undefined
      // 首次：读入全部（含自己以前写的），再把文件夹里缺的补进自己的日志
      serial(async () => {
        const all = await s.readNew({ includeOwn: true })
        if (closed) return
        const merged = all.length ? Y.mergeUpdates(all) : null
        if (merged) Y.applyUpdate(doc, merged, origin)
        // 先挂监听再补写：补写期间的本地修改进 pending，不会漏（重复的 update 无害）
        doc.on('update', onUpdate)
        const missing = Y.encodeStateAsUpdate(doc, merged ? Y.encodeStateVectorFromUpdate(merged) : undefined)
        // 空 update 是 2 字节
        if (missing.length > 2) await s.append(missing)
        if (poll > 0 && !closed) timer = setInterval(pull, poll)
      })

      const onHide = () => {
        if (document.visibilityState === 'hidden') void flush()
      }
      const hasDom = typeof window !== 'undefined' && typeof document !== 'undefined'
      if (hasDom) {
        window.addEventListener('pagehide', flush)
        document.addEventListener('visibilitychange', onHide)
      }

      return () => {
        void flush()
        closed = true
        clearInterval(timer)
        doc.off('update', onUpdate)
        if (hasDom) {
          window.removeEventListener('pagehide', flush)
          document.removeEventListener('visibilitychange', onHide)
        }
      }
    },
  }
}

/* ------------------------------------------------------------------ */

/**
 * 浏览器 File System Access：`showDirectoryPicker()` 拿到的目录句柄 → InkStoreIO。
 * 追加通过 `createWritable({ keepExistingData: true })` 实现（浏览器会复制整个文件，所以调用方要批量写）。
 */
export function fileSystemAccessIO(root: FileSystemDirectoryHandle): InkStoreIO {
  const dirOf = async (path: string, create: boolean) => {
    let d = root
    for (const part of path.split('/').filter(Boolean)) d = await d.getDirectoryHandle(part, { create })
    return d
  }
  const split = (path: string) => {
    const i = path.lastIndexOf('/')
    return [path.slice(0, i), path.slice(i + 1)] as const
  }
  const fileOf = async (path: string, create: boolean) => {
    const [dir, name] = split(path)
    return (await dirOf(dir, create)).getFileHandle(name, { create })
  }
  return {
    async list(dir) {
      let d: FileSystemDirectoryHandle
      try {
        d = await dirOf(dir, false)
      } catch {
        return []
      }
      const out: { name: string; size: number }[] = []
      for await (const [name, h] of (d as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries())
        if (h.kind === 'file') out.push({ name, size: (await (h as FileSystemFileHandle).getFile()).size })
      return out
    },
    async read(path, offset = 0) {
      const f = await (await fileOf(path, false)).getFile()
      return new Uint8Array(await f.slice(offset).arrayBuffer())
    },
    async append(path, data) {
      const h = await fileOf(path, true)
      const size = (await h.getFile()).size
      const w = await h.createWritable({ keepExistingData: true })
      await w.seek(size)
      await w.write(data as Uint8Array<ArrayBuffer>)
      await w.close()
    },
    async write(path, data) {
      const w = await (await fileOf(path, true)).createWritable()
      await w.write(data as Uint8Array<ArrayBuffer>)
      await w.close()
    },
  }
}

/** 内存实现：测试用 */
export function memoryInkIO(): InkStoreIO & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>()
  const cat = (a: Uint8Array, b: Uint8Array) => {
    const out = new Uint8Array(a.length + b.length)
    out.set(a)
    out.set(b, a.length)
    return out
  }
  return {
    files,
    async list(dir) {
      const pre = `${dir}/`
      return [...files].filter(([p]) => p.startsWith(pre) && !p.slice(pre.length).includes('/')).map(([p, d]) => ({ name: p.slice(pre.length), size: d.length }))
    },
    async read(path, offset = 0) {
      const d = files.get(path)
      if (!d) throw new Error(`ENOENT ${path}`)
      return d.slice(offset)
    },
    async append(path, data) {
      files.set(path, cat(files.get(path) ?? new Uint8Array(), data))
    },
    async write(path, data) {
      files.set(path, data.slice())
    },
  }
}
