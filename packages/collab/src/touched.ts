import type { Node as PMNode } from '@tiptap/pm/model'
import type { Transform } from '@tiptap/pm/transform'

const idOf = (node: PMNode): string | null =>
  node.type.spec.attrs && 'id' in node.type.spec.attrs ? ((node.attrs.id as string | null) ?? null) : null

/** 本次变换改动过的区间（最终文档坐标） */
export function changedRanges(tr: Transform): [number, number][] {
  let ranges: [number, number][] = []
  for (const map of tr.mapping.maps) {
    ranges = ranges.map(([f, t]) => [map.map(f, -1), map.map(t, 1)] as [number, number])
    map.forEach((_a, _b, from, to) => ranges.push([from, to]))
  }
  return ranges
}

/**
 * 区间涉及的块 ID：两端所在的最内层带 ID 的块，以及完全落在区间内的带 ID 的块。
 * 外层容器（列表、Callout）只在自身被整体插入时计入，避免一次输入把整个列表标成「修改」。
 */
export function blocksInRanges(doc: PMNode, ranges: [number, number][]): Set<string> {
  const ids = new Set<string>()
  const size = doc.content.size
  const innermost = (pos: number) => {
    const $p = doc.resolve(Math.max(0, Math.min(pos, size)))
    for (let d = $p.depth; d > 0; d--) {
      const id = idOf($p.node(d))
      if (id) return void ids.add(id)
    }
    // 落在两个顶层块之间：取后面那个
    const after = $p.nodeAfter
    const id = after && idOf(after)
    if (id) ids.add(id)
  }
  for (const [f, t] of ranges) {
    innermost(f)
    if (t > f) {
      innermost(t)
      doc.nodesBetween(f, Math.min(t, size), (node, pos) => {
        const id = idOf(node)
        if (id && pos >= f && pos + node.nodeSize <= t) ids.add(id)
        return !node.isTextblock
      })
    }
  }
  return ids
}
