import { createHash, randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  checkout,
  docText,
  formatSyncReport,
  importFile,
  type InkUser,
  type PeerKind,
  readDocId,
  status,
  sync,
  type SyncIO,
} from '@inkwell/collab'
import { elementManual } from '@inkwell/core'
import { elementsOfExtensions, markdownGuide } from '@inkwell/markdown'
import { initWorkspace, nodeBaseStore, nodeFiles, openWorkspace, type Workspace } from './workspace'

export interface RunContext {
  cwd: string
  out: (s: string) => void
  err: (s: string) => void
}

const HELP = `inkwell —— 墨池文档的 .md 工作副本

用法：
  inkwell init                                   在当前目录创建 .inkwell/
  inkwell ls                                     列出文档
  inkwell cat <docId>                            打印文档的 Inkwell Markdown
  inkwell checkout <docId> <file> --as <名字>    写出工作副本，绑定身份
  inkwell sync <file...> [--as <名字>] [--no-pull]
                                                 推送修改、合并、按需更新本地文件；
                                                 没有 inkwell frontmatter 的文件导入为新文档
  inkwell status                                 列出工作副本及是否有未同步的修改
  inkwell manual                                 语法说明、元素手册与工作流（放进 Agent 的系统提示）

选项：
  --as <名字>     身份（默认记为 Agent；加 --human 记为真人）
  --force         checkout 时覆盖已有文件
  --config <路径>  指定 inkwell.config.*（默认取工作区根目录）

退出码：0 正常；1 出错；2 同步时两边改了同一块，需要复核`

const WORKFLOW = `## 工作流（inkwell CLI）

1. 第一次：\`inkwell checkout <docId> <文件> --as "<你的名字>"\`，之后这个文件的修改都记在你名下
2. 用 Read / Edit 直接修改文件；在你运行 sync 之前，没有任何程序会改写它
3. 改完运行 \`inkwell sync <文件>\`，阅读同步报告：
   - 「本地文件已更新」：别人期间也改过，继续编辑前先重新 Read
   - 「重叠」（退出码 2）：你和别人改了同一块，按报告里的合并结果复核并修正，再 sync
4. 不要写块 ID 注释，也不要删除文件开头的 \`inkwell:\` frontmatter`

function identity(name: string, human: boolean): InkUser & { kind: PeerKind } {
  const h = createHash('sha1').update(name).digest('hex').slice(0, 8)
  return { id: `${human ? 'u' : 'a'}_${h}`, name, kind: human ? 'human' : 'agent' }
}

const ioOf = (ws: Workspace): SyncIO => {
  const files = nodeFiles()
  const base = nodeBaseStore(ws.root)
  // 基准按相对工作区根目录的路径存，文件按 cwd 读写
  return {
    file: files,
    base: { get: (p) => base.get(ws.key(p)), set: (p, w) => base.set(ws.key(p), w), delete: (p) => base.delete(ws.key(p)), list: base.list },
  }
}

const titleOf = (md: string) => {
  const body = md.replace(/^---[\s\S]*?\n---\n/, '')
  const line = body.split('\n').find((l) => l.trim()) ?? ''
  return line.replace(/^#+\s*/, '').trim()
}

export async function run(argv: string[], ctx: RunContext): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      as: { type: 'string' },
      human: { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
      'no-pull': { type: 'boolean', default: false },
      config: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })
  const [cmd, ...args] = positionals
  if (!cmd || values.help) {
    ctx.out(HELP)
    return cmd || values.help ? 0 : 1
  }
  const as = values.as ? identity(values.as, values.human) : undefined

  if (cmd === 'init') {
    const root = await initWorkspace(ctx.cwd)
    ctx.out(`已初始化：${resolve(root, '.inkwell')}`)
    return 0
  }

  const ws = await openWorkspace(ctx.cwd, { config: values.config })
  try {
    const io = ioOf(ws)
    switch (cmd) {
      case 'ls': {
        const ids = await ws.docIds()
        if (!ids.length) ctx.out('（没有文档）')
        for (const id of ids) {
          const doc = await ws.open(id)
          ctx.out(`${id}\t${titleOf(docText(doc, ws.env)) || '（空）'}`)
        }
        return 0
      }
      case 'cat': {
        const [id] = args
        if (!id) throw new Error('用法：inkwell cat <docId>')
        const doc = await ws.open(id)
        ctx.out(docText(doc, ws.env))
        return 0
      }
      case 'checkout': {
        const [id, file] = args
        if (!id || !file) throw new Error('用法：inkwell checkout <docId> <file> --as <名字>')
        if (!as) throw new Error('checkout 需要 --as 指定身份')
        if (!(await ws.docIds()).includes(id)) throw new Error(`没有文档 ${id}（inkwell ls 查看）`)
        const doc = await ws.open(id)
        await checkout(doc, resolve(ctx.cwd, file), as, io, ws.env, { force: values.force })
        ctx.out(`已检出 ${id} → ${file}（身份：${as.name}）`)
        return 0
      }
      case 'sync': {
        if (!args.length) throw new Error('用法：inkwell sync <file...>')
        let code = 0
        for (const file of args) {
          const path = resolve(ctx.cwd, file)
          const cur = await io.file.read(path)
          if (!cur) throw new Error(`找不到文件：${file}`)
          const id = readDocId(cur.text) ?? (await io.base.get(path))?.docId
          let report
          if (!id) {
            if (!as) throw new Error(`${file} 是新文件，导入需要 --as 指定身份`)
            const doc = await ws.open(`d_${randomBytes(5).toString('hex')}`)
            report = await importFile(doc, path, as, io, ws.env)
          } else {
            const doc = await ws.open(id)
            report = await sync(doc, path, io, ws.env, { pull: !values['no-pull'], as })
          }
          if (args.length > 1) ctx.out(`== ${file}`)
          ctx.out(formatSyncReport(report))
          if (report.overlaps.length) code = 2
        }
        return code
      }
      case 'status': {
        const paths = (await io.base.list?.()) ?? []
        if (!paths.length) ctx.out('（没有工作副本）')
        for (const p of paths) {
          const abs = resolve(ws.root, p)
          const wc = await io.base.get(abs)
          if (!wc) continue
          const doc = await ws.open(wc.docId)
          const s = await status(doc, abs, io, ws.env)
          const flags = [s.missing ? '文件已删除' : s.local ? '有未推送的修改' : '', s.remote ? '文档有新修改' : ''].filter(Boolean)
          ctx.out(`${p}\t${wc.docId}\t${wc.as.name}\t${flags.join('，') || '已同步'}`)
        }
        return 0
      }
      case 'manual': {
        const elements = elementsOfExtensions(ws.env.extensions)
        ctx.out([markdownGuide(), elementManual(elements), WORKFLOW].filter(Boolean).join('\n\n'))
        return 0
      }
      default:
        ctx.err(`未知命令：${cmd}\n\n${HELP}`)
        return 1
    }
  } finally {
    await ws.close()
  }
}
