/** 一处文字替换：在旧串的 `at`（UTF-16 下标）删掉 `del` 个码元，插入 `ins` */
export interface TextEdit {
  at: number
  del: number
  ins: string
}

type Op = 0 | 1 | -1 // 相等 / 插入 / 删除

/** Myers 差分（按码点，不会切开代理对）；D 超过上限返回 null */
function myers(a: string[], b: string[], maxD: number): Op[] | null {
  const n = a.length
  const m = b.length
  const max = n + m
  const off = max + 1
  const v = new Int32Array(2 * max + 3)
  const trace: Int32Array[] = []
  for (let d = 0; d <= Math.min(max, maxD); d++) {
    trace.push(v.slice())
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1]! < v[off + k + 1]!) ? v[off + k + 1]! : v[off + k - 1]! + 1
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) {
        x++
        y++
      }
      v[off + k] = x
      if (x >= n && y >= m) {
        // 回溯
        const ops: Op[] = []
        let cx = n
        let cy = m
        for (let dd = d; dd > 0; dd--) {
          const pv = trace[dd]!
          const kk = cx - cy
          const prevK = kk === -dd || (kk !== dd && pv[off + kk - 1]! < pv[off + kk + 1]!) ? kk + 1 : kk - 1
          const px = pv[off + prevK]!
          const py = px - prevK
          while (cx > px && cy > py) {
            ops.push(0)
            cx--
            cy--
          }
          ops.push(cx === px ? 1 : -1)
          cx = px
          cy = py
        }
        while (cx > 0 && cy > 0) {
          ops.push(0)
          cx--
          cy--
        }
        return ops.reverse()
      }
    }
  }
  return null
}

/**
 * 字符级差异。与只取公共前后缀相比，块内多处修改时中间未改的文字保持原样（作者归属不变）。
 * 夹在两处修改之间、只有一两个字的相同片段并入修改，避免改写一句话时结果支离破碎。
 */
export function diffText(before: string, after: string, { maxD = 2000 }: { maxD?: number } = {}): TextEdit[] {
  if (before === after) return []
  const a = Array.from(before)
  const b = Array.from(after)
  let pre = 0
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++
  let suf = 0
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++
  const ma = a.slice(pre, a.length - suf)
  const mb = b.slice(pre, b.length - suf)
  const ops = myers(ma, mb, maxD) ?? [...ma.map(() => -1 as Op), ...mb.map(() => 1 as Op)]

  // 分段：相等段与修改段交替
  type Seg = { eq: true; a: string[] } | { eq: false; del: string[]; ins: string[] }
  const segs: Seg[] = []
  let i = 0
  let j = 0
  for (const op of ops) {
    const last = segs[segs.length - 1]
    if (op === 0) {
      if (last?.eq) last.a.push(ma[i]!)
      else segs.push({ eq: true, a: [ma[i]!] })
      i++
      j++
    } else {
      const seg = last && !last.eq ? last : (segs[segs.push({ eq: false, del: [], ins: [] }) - 1] as Extract<Seg, { eq: false }>)
      if (op === -1) seg.del.push(ma[i++]!)
      else seg.ins.push(mb[j++]!)
    }
  }
  // 短的相同片段并入两侧的修改
  for (let k = 1; k < segs.length - 1; k++) {
    const s = segs[k]!
    const l = segs[k - 1]!
    const r = segs[k + 1]!
    if (s.eq && !l.eq && !r.eq && s.a.length <= 2 && s.a.length < Math.max(l.del.length + l.ins.length, r.del.length + r.ins.length)) {
      segs.splice(k - 1, 3, { eq: false, del: [...l.del, ...s.a, ...r.del], ins: [...l.ins, ...s.a, ...r.ins] })
      k -= 2
      if (k < 0) k = 0
    }
  }

  const edits: TextEdit[] = []
  let at = a.slice(0, pre).join('').length
  for (const s of segs) {
    if (s.eq) at += s.a.join('').length
    else {
      const del = s.del.join('').length
      edits.push({ at, del, ins: s.ins.join('') })
      at += del
    }
  }
  return edits
}
