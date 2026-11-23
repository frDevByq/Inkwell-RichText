import { describe, expect, it } from 'vitest'
import { alignBlocks, similarity } from './align'

const pairs = (r: ReturnType<typeof alignBlocks>) => r.pairs.map((p) => [p.a, p.b, p.same, p.moved])

describe('alignBlocks', () => {
  it('不变的块按顺序配对', () => {
    const r = alignBlocks(['a', 'b', 'c'], ['a', 'b', 'c'])
    expect(pairs(r)).toEqual([
      [0, 0, true, false],
      [1, 1, true, false],
      [2, 2, true, false],
    ])
    expect(r.added).toEqual([])
    expect(r.removed).toEqual([])
  })

  it('原地修改：相似的块配对，不当成删了又加', () => {
    const r = alignBlocks(['标题', '今天天气很好，适合出门散步', '结尾'], ['标题', '今天天气很好，适合出门跑步', '结尾'])
    expect(pairs(r)).toEqual([
      [0, 0, true, false],
      [1, 1, false, false],
      [2, 2, true, false],
    ])
  })

  it('插入与删除', () => {
    const r = alignBlocks(['a', 'b', 'c'], ['a', 'x', 'c'])
    // b 与 x 完全不像：删除 b，新增 x
    expect(r.removed).toEqual([1])
    expect(r.added).toEqual([1])
  })

  it('移动：key 相同的块跨位置配对并标记 moved', () => {
    const r = alignBlocks(['一段很长的第一段内容', '第二段', '第三段落内容'], ['第三段落内容', '一段很长的第一段内容', '第二段'])
    const moved = r.pairs.filter((p) => p.moved)
    expect(moved).toHaveLength(1)
    expect(r.pairs.every((p) => p.same)).toBe(true)
    expect(r.added).toEqual([])
    expect(r.removed).toEqual([])
  })

  it('移动并修改：高度相似也能识别', () => {
    const a = ['开头', '中间', '这是一段会被挪到最后并且稍微改一下的文字']
    const b = ['这是一段会被挪到最后并且稍微改了一下的文字', '开头', '中间']
    const r = alignBlocks(a, b)
    expect(r.pairs.find((p) => p.b === 0)).toMatchObject({ a: 2, same: false, moved: true })
  })

  it('相似度：类型不同打折，空块之间中性', () => {
    expect(similarity({ key: '1', text: 'abc', type: 'p' }, { key: '2', text: 'abc', type: 'p' })).toBe(1)
    expect(similarity({ key: '1', text: 'abc', type: 'p' }, { key: '2', text: 'abc', type: 'h' })).toBeCloseTo(0.8)
    expect(similarity({ key: '1', text: '' }, { key: '2', text: '' })).toBe(0.5)
  })
})
