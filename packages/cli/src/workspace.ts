import { createHash, randomBytes } from 'node:crypto'
import { appendFile, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { hostname, userInfo } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  type BaseStore,
  createInkwellDoc,
  type FileAdapter,
  FileConflict,
  inkFolderPersistence,
  type InkFolderPersistence,
  type InkStoreIO,
  type InkwellDoc,
  type SyncEnv,
  type WorkingCopy,
} from '@inkwell/collab'
import { type HeadlessElements, headlessExtensions } from '@inkwell/core'
import { createMarkdown, elementsOfExtensions } from '@inkwell/markdown'
import { type Extensions, getSchema } from '@tiptap/core'

export const DIR = '.inkwell'
const CONFIGS = ['inkwell.config.ts', 'inkwell.config.mts', 'inkwell.config.mjs', 'inkwell.config.js']

const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  )

/** 从 cwd 向上找含 `.inkwell/` 的目录 */
export async function findRoot(cwd: string): Promise<string | null> {
  let d = resolve(cwd)
  for (;;) {
    if (await exists(join(d, DIR))) return d
    const up = dirname(d)
    if (up === d) return null
    d = up
  }
}

/** Node fs → InkStoreIO（路径相对工作区根目录） */
export function nodeInkIO(root: string): InkStoreIO {
  const abs = (p: string) => join(root, ...p.split('/'))
  return {
    async list(dir) {
      try {
        const ents = await readdir(abs(dir), { withFileTypes: true })
        return Promise.all(ents.filter((e) => e.isFile()).map(async (e) => ({ name: e.name, size: (await stat(join(abs(dir), e.name))).size })))
      } catch {
        return []
      }
    },
    async read(path, offset = 0) {
      const fh = await open(abs(path), 'r')
      try {
        const { size } = await fh.stat()
        const buf = new Uint8Array(Math.max(0, size - offset))
        if (buf.length) await fh.read(buf, 0, buf.length, offset)
        return buf
      } finally {
        await fh.close()
      }
    },
    async append(path, data) {
      await mkdir(dirname(abs(path)), { recursive: true })
      await appendFile(abs(path), data)
    },
    async write(path, data) {
      await mkdir(dirname(abs(path)), { recursive: true })
      // 先写临时文件再改名，读取方不会读到一半
      const tmp = `${abs(path)}.${randomBytes(4).toString('hex')}.tmp`
      await writeFile(tmp, data)
      await rename(tmp, abs(path))
    },
  }
}

const versionOf = (s: { mtimeMs: number; size: number }) => `${s.mtimeMs}:${s.size}`

/** 文本文件（路径相对 cwd 或绝对） */
export function nodeFiles(): FileAdapter {
  return {
    async read(path) {
      try {
        const [text, s] = await Promise.all([readFile(path, 'utf8'), stat(path)])
        return { text, version: versionOf(s) }
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw e
      }
    },
    async write(path, text, expected) {
      if (expected != null) {
        const s = await stat(path).catch(() => null)
        if (!s || versionOf(s) !== expected) throw new FileConflict(path)
      }
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, text)
      return { version: versionOf(await stat(path)) }
    },
  }
}

interface StoredCopy extends Omit<WorkingCopy, 'snapshot'> {
  path: string
  snapshot: string
}

/** 基准存在 `.inkwell/base/<路径哈希>.json`（不进 git）；键是相对工作区根目录的路径 */
export function nodeBaseStore(root: string): BaseStore {
  const dir = join(root, DIR, 'base')
  const fileOf = (path: string) => join(dir, `${createHash('sha1').update(path).digest('hex').slice(0, 16)}.json`)
  return {
    async get(path) {
      try {
        const s = JSON.parse(await readFile(fileOf(path), 'utf8')) as StoredCopy
        return { docId: s.docId, as: s.as, text: s.text, snapshot: new Uint8Array(Buffer.from(s.snapshot, 'base64')) }
      } catch {
        return null
      }
    },
    async set(path, w) {
      await mkdir(dir, { recursive: true })
      const s: StoredCopy = { path, docId: w.docId, as: w.as, text: w.text, snapshot: Buffer.from(w.snapshot).toString('base64') }
      await writeFile(fileOf(path), JSON.stringify(s))
    },
    async delete(path) {
      await rm(fileOf(path), { force: true })
    },
    async list() {
      const names = await readdir(dir).catch(() => [] as string[])
      const out: string[] = []
      for (const n of names) {
        if (!n.endsWith('.json')) continue
        try {
          out.push((JSON.parse(await readFile(join(dir, n), 'utf8')) as StoredCopy).path)
        } catch {
          // 坏文件跳过
        }
      }
      return out.sort()
    },
  }
}

/** inkwell.config.* 的默认导出：宿主的自定义元素（defineBlock 去掉 render 的 spec） */
export type InkwellConfig = HeadlessElements

export async function loadConfig(root: string, explicit?: string): Promise<{ config: InkwellConfig; path: string | null }> {
  const candidates = explicit ? [resolve(explicit)] : CONFIGS.map((c) => join(root, c))
  for (const p of candidates) {
    if (!(await exists(p))) {
      if (explicit) throw new Error(`找不到配置文件：${p}`)
      continue
    }
    const mod = (await import(pathToFileURL(p).href)) as { default?: InkwellConfig }
    return { config: mod.default ?? {}, path: p }
  }
  return { config: {}, path: null }
}

export function envOf(config: InkwellConfig): SyncEnv & { extensions: Extensions } {
  const extensions = headlessExtensions(config)
  const schema = getSchema(extensions)
  return { schema, markdown: createMarkdown({ schema, elements: elementsOfExtensions(extensions) }), extensions }
}

/** 本机命令行的写入方标识：每台机器一个，`.ink` 日志各写各的 */
export function cliWriter(): string {
  let user = 'user'
  try {
    user = userInfo().username
  } catch {
    // 某些容器里拿不到用户名
  }
  return `cli-${createHash('sha1').update(`${hostname()}:${user}`).digest('hex').slice(0, 8)}`
}

export interface Workspace {
  root: string
  env: SyncEnv & { extensions: Extensions }
  configPath: string | null
  persistence: InkFolderPersistence
  /** 相对工作区根目录、用 `/` 分隔的路径（基准的键） */
  key(file: string): string
  open(docId: string): Promise<InkwellDoc>
  docIds(): Promise<string[]>
  close(): Promise<void>
}

export async function openWorkspace(cwd: string, { config: configPath, init = false }: { config?: string; init?: boolean } = {}): Promise<Workspace> {
  let root = await findRoot(cwd)
  if (!root) {
    if (!init) throw new Error(`没有找到 ${DIR}/ 目录：先在工作区根目录运行 inkwell init`)
    root = resolve(cwd)
  }
  const { config, path } = await loadConfig(root, configPath)
  const env = envOf(config)
  const persistence = inkFolderPersistence({ io: nodeInkIO(root), writer: cliWriter() })
  const docs = new Map<string, InkwellDoc>()
  return {
    root,
    env,
    configPath: path,
    persistence,
    key: (file) => relative(root, resolve(cwd, file)).split(sep).join('/'),
    async open(docId) {
      let doc = docs.get(docId)
      if (!doc) docs.set(docId, (doc = createInkwellDoc({ id: docId, persistence, autoVersion: false, register: false })))
      await doc.whenLoaded
      return doc
    },
    async docIds() {
      const ents = await readdir(join(root, DIR, 'docs'), { withFileTypes: true }).catch(() => [])
      return ents.filter((e) => e.isDirectory()).map((e) => e.name).sort()
    },
    async close() {
      await persistence.flush()
      for (const d of docs.values()) d.destroy()
    },
  }
}

/** 创建 `.inkwell/`：docs 进 git，base 是本机状态 */
export async function initWorkspace(cwd: string): Promise<string> {
  const root = resolve(cwd)
  await mkdir(join(root, DIR, 'docs'), { recursive: true })
  const gi = join(root, DIR, '.gitignore')
  if (!(await exists(gi))) await writeFile(gi, '# 工作副本的同步基准，只对本机有意义\nbase/\n')
  return root
}
