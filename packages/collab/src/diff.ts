import type { InkMarkdown } from '@inkwell/markdown'
import type { Node as PMNode } from '@tiptap/pm/model'

export interface BlockChange {
  /** 块 ID；没有 ID 的块用序号代替 */
  id: string
  type: 'added' | 'removed' | 'changed' | 'same'
  before?: string
  after?: string
}

/**
 * 两个版本按顶层块比较（块 ID 稳定，所以能分辨「修改」和「删了又加」）。
 * 结果按新版本的顺序排列，删除的块放在它原来的前一个块后面。
 */
export function diffBlocks(before: PMNode, after: PMNode, md: InkMarkdown): BlockChange[] {
  const blocks = (doc: PMNode) => {
    const out: { id: string; md: string }[] = []
    doc.forEach((node, _pos, i) => {
      const one = doc.type.create(null, node)
      out.push({ id: (node.attrs.id as string | null) ?? `#${i}`, md: md.serialize(one).trimEnd() })
    })
    return out
  }
  const a = blocks(before)
  const b = blocks(after)
  const inB = new Set(b.map((x) => x.id))
  const aById = new Map(a.map((x) => [x.id, x]))
  // 删除的块挂在它在旧版本里的前一个仍存在的块后面
  const removedAfter = new Map<string | null, BlockChange[]>()
  let anchor: string | null = null
  for (const x of a) {
    if (inB.has(x.id)) anchor = x.id
    else {
      const list = removedAfter.get(anchor) ?? []
      list.push({ id: x.id, type: 'removed', before: x.md })
      removedAfter.set(anchor, list)
    }
  }
  const out: BlockChange[] = [...(removedAfter.get(null) ?? [])]
  for (const x of b) {
    const old = aById.get(x.id)
    if (!old) out.push({ id: x.id, type: 'added', after: x.md })
    else if (old.md !== x.md) out.push({ id: x.id, type: 'changed', before: old.md, after: x.md })
    else out.push({ id: x.id, type: 'same', after: x.md })
    out.push(...(removedAfter.get(x.id) ?? []))
  }
  return out
}
