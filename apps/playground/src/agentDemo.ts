import type { AgentPeer, BlockOp } from '@inkwell/react'

/**
 * 模拟的 Agent「脑」：真实场景里由宿主调 LLM 得到 BlockOp / 流式文本，
 * 这里用写死的脚本演示组件库提供的「手」。
 */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** 从带 ID 的 Markdown 里按顺序取块：[id, 首行文本] */
function blocksOf(agent: AgentPeer): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = []
  const lines = agent.read().split('\n')
  for (let i = 0; i < lines.length; i++) {
    // 引用 / Callout 里的块：注释行带 `> ` 前缀，正文行同样去掉前缀
    const m = /^(?:> )*<!-- @(b_[0-9a-z]+) -->$/.exec(lines[i]!)
    if (m) out.push({ id: m[1]!, text: (lines[i + 1] ?? '').replace(/^(?:> ?)+/, '') })
  }
  return out
}

const CONTINUATION = `### Agent 续写

这一段由进程内 Agent **流式写入**：它是同一个 Y.Doc 的另一个对等端，有自己的光标和身份色，写入的文字会先用身份色闪一下再褪去。

- 作者归属：打开「作者视图」可以看到哪些字是 Agent 写的
- 撤销隔离：按 ⌘Z 只会撤销你自己的修改
- 版本：Agent 第一次写入前自动留了一个「修改前」版本
`

/** 把文本切成大小不一的片段，模拟 LLM 的 token 流 */
async function* tokens(text: string) {
  let i = 0
  while (i < text.length) {
    const n = 2 + Math.floor(Math.random() * 6)
    yield text.slice(i, i + n)
    i += n
    await sleep(30 + Math.random() * 60)
  }
}

export async function continueWriting(agent: AgentPeer, log: (s: string) => void) {
  const blocks = blocksOf(agent)
  const last = blocks[blocks.length - 1]
  log(`stream({ after: ${last?.id ?? "'end'"} })`)
  const s = agent.stream({ after: last?.id ?? 'end' })
  for await (const t of tokens(CONTINUATION)) s.write(t)
  const ids = await s.end()
  log(`完成：${ids.length} 个块`)
}

export async function polish(agent: AgentPeer, log: (s: string) => void) {
  const blocks = blocksOf(agent)
  const edits: [RegExp, string, string][] = [
    [/^临池学书/, '临池学书，池水尽墨。', '临池学书，池水尽墨——'],
    [/^所有变化都有弹簧动画/, '所有变化都有弹簧动画', '每一处变化都有弹簧动画'],
    [/^下面的进度条/, '自定义块', '自定义元素'],
  ]
  for (const [match, find, replace] of edits) {
    const b = blocks.find((x) => match.test(x.text))
    if (!b) continue
    agent.setCursor({ block: b.id, offset: 0 })
    await sleep(700)
    const op: BlockOp = { op: 'patch', id: b.id, find, replace }
    try {
      agent.apply([op])
      log(`patch ${b.id}：「${find}」→「${replace}」`)
    } catch (e) {
      log(`跳过 ${b.id}：${(e as Error).message}`)
    }
    agent.setCursor({ block: b.id })
    await sleep(500)
  }
}

export async function summarize(agent: AgentPeer, log: (s: string) => void) {
  const blocks = blocksOf(agent)
  const title = blocks.find((b) => b.text.startsWith('# '))
  const ops: BlockOp[] = [
    {
      op: 'insert',
      after: title?.id ?? 'start',
      markdown: ':::callout{tone=info}\n**摘要**（Agent）：本文介绍墨池的输入手感、自定义元素、Inkwell Markdown 与本地协作。\n:::',
    },
  ]
  const { ids } = agent.apply(ops)
  agent.setCursor({ block: ids[0]![0]! })
  log(`insert callout → ${ids[0]![0]}`)
}

/** 让进度条往前走：setAttrs 也会按元素声明规整属性 */
export async function bumpProgress(agent: AgentPeer, log: (s: string) => void) {
  const b = blocksOf(agent).find((x) => x.text.startsWith('::progress'))
  if (!b) return log('没有进度条')
  for (let v = 0; v < 4; v++) {
    const cur = Number(/value=(\d+)/.exec(agent.get(b.id) ?? '')?.[1] ?? 0)
    const next = Math.min(100, cur + 10)
    agent.apply([{ op: 'setAttrs', id: b.id, attrs: { value: next } }])
    log(`setAttrs ${b.id} value=${next}`)
    await sleep(500)
  }
}
