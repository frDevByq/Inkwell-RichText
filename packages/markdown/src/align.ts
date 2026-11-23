/** 参与对齐的一个块：key 相同视为完全相同；text 用来算相似度；type 不同的块相似度打折 */
export interface AlignItem {
  key: string
  text: string
  type?: string
}

export interface AlignPair {
  a: number
  b: number
  /** key 完全相同 */
  same: boolean
  /** 相对其他配对的顺序变了（移动） */
  moved: boolean
}

export interface Alignment {
  /** 按 b 的顺序排列 */
  pairs: AlignPair[]
  /** a 中没有配对的（删除） */
  removed: number[]
  /** b 中没有配对的（新增） */
  added: number[]
}

export interface AlignOptions {
  /** 原地修改的最低相似度，默认 0.4 */
  threshold?: number
  /** 识别为「移动并修改」的最低相似度，默认 0.7 */
  moveThreshold?: number
}

const bigrams = (s: string): Map<string, number> => {
  const m = new Map<string, number>()
  const t = s.replace(/\s+/g, ' ').trim()
  if (t.length === 1) m.set(t, 1)
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2)
    m.set(g, (m.get(g) ?? 0) + 1)
  }
  return m
}

/** Dice 系数（字符二元组），对中文同样有效 */
export function similarity(x: AlignItem, y: AlignItem): number {
  if (x.key === y.key) return 1
  const a = bigrams(x.text)
  const b = bigrams(y.text)
  let s: number
  if (!a.size && !b.size) s = 0.5
  else if (!a.size || !b.size) s = 0
  else {
    let hit = 0
    let total = 0
    for (const [g, n] of a) {
      hit += Math.min(n, b.get(g) ?? 0)
      total += n
    }
    for (const n of b.values()) total += n
    s = (2 * hit) / total
  }
  return x.type === y.type ? s : s * 0.8
}

/** 最长公共子序列（按 key） */
function lcs(a: string[], b: string[]): [number, number][] {
  const n = a.length
  const m = b.length
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
  const out: [number, number][] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) out.push([i++, j++])
    else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i++
    else j++
  }
  return out
}

/** 两段之间按顺序配对，使相似度之和最大（只计超过阈值的配对） */
function alignGap(a: AlignItem[], ai: number[], b: AlignItem[], bi: number[], threshold: number): [number, number][] {
  const n = ai.length
  const m = bi.length
  if (!n || !m) return []
  const score = (i: number, j: number) => {
    const s = similarity(a[ai[i]!]!, b[bi[j]!]!)
    return s >= threshold ? s : -1
  }
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) {
      const s = score(i, j)
      dp[i]![j] = Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!, s > 0 ? dp[i + 1]![j + 1]! + s : -Infinity)
    }
  const out: [number, number][] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    const s = score(i, j)
    if (s > 0 && dp[i]![j] === dp[i + 1]![j + 1]! + s) out.push([ai[i++]!, bi[j++]!])
    else if (dp[i]![j] === dp[i + 1]![j]) i++
    else j++
  }
  return out
}

/**
 * 两个版本的块序列对齐：先按 key 求最长公共子序列（未变的块），
 * 再在每段空隙里按相似度配对（原地修改），最后在剩余的块之间找移动（key 相同或高度相似）。
 * 纯函数，不依赖 Yjs 和 ProseMirror。
 */
export function alignBlocks(a: (AlignItem | string)[], b: (AlignItem | string)[], options: AlignOptions = {}): Alignment {
  const { threshold = 0.4, moveThreshold = 0.7 } = options
  const norm = (x: AlignItem | string): AlignItem => (typeof x === 'string' ? { key: x, text: x } : x)
  const A = a.map(norm)
  const B = b.map(norm)

  // 首尾相同的部分直接配对，LCS 只算中间
  let pre = 0
  while (pre < A.length && pre < B.length && A[pre]!.key === B[pre]!.key) pre++
  let suf = 0
  while (suf < A.length - pre && suf < B.length - pre && A[A.length - 1 - suf]!.key === B[B.length - 1 - suf]!.key) suf++

  const anchors: [number, number][] = []
  for (let i = 0; i < pre; i++) anchors.push([i, i])
  const midA = A.slice(pre, A.length - suf).map((x) => x.key)
  const midB = B.slice(pre, B.length - suf).map((x) => x.key)
  for (const [i, j] of lcs(midA, midB)) anchors.push([i + pre, j + pre])
  for (let k = suf; k > 0; k--) anchors.push([A.length - k, B.length - k])

  const pairOfB = new Map<number, AlignPair>()
  const usedA = new Set<number>()
  const add = (i: number, j: number, moved: boolean) => {
    pairOfB.set(j, { a: i, b: j, same: A[i]!.key === B[j]!.key, moved })
    usedA.add(i)
  }
  for (const [i, j] of anchors) add(i, j, false)

  // 空隙里的原地修改
  let pa = -1
  let pb = -1
  for (const [i, j] of [...anchors, [A.length, B.length] as [number, number]]) {
    const ga = Array.from({ length: i - pa - 1 }, (_, k) => pa + 1 + k)
    const gb = Array.from({ length: j - pb - 1 }, (_, k) => pb + 1 + k)
    for (const [x, y] of alignGap(A, ga, B, gb, threshold)) add(x, y, false)
    pa = i
    pb = j
  }

  // 剩下的：跨空隙的移动
  const restA = () => A.map((_, i) => i).filter((i) => !usedA.has(i))
  const restB = () => B.map((_, j) => j).filter((j) => !pairOfB.has(j))
  for (const j of restB()) {
    const i = restA().find((i) => A[i]!.key === B[j]!.key)
    if (i != null) add(i, j, true)
  }
  for (const j of restB()) {
    let best = -1
    let bestS = moveThreshold
    for (const i of restA()) {
      const s = similarity(A[i]!, B[j]!)
      if (s >= bestS) {
        best = i
        bestS = s
      }
    }
    if (best >= 0) add(best, j, true)
  }

  const pairs = [...pairOfB.values()].sort((x, y) => x.b - y.b)
  return { pairs, removed: restA(), added: restB() }
}
