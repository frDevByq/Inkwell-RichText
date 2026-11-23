import type { BlockMeta, InkwellDoc, Peer, ResolvedUser, Version } from '@inkwell/collab'
import { useEffect, useState } from 'react'
import { useInkwell } from '../context'

/** 当前编辑器绑定的协作文档；未传 doc 时为 null */
export function useInkwellDoc(): InkwellDoc | null {
  return useInkwell().doc
}

function useDocValue<T>(doc: InkwellDoc | null, read: (doc: InkwellDoc) => T, fallback: T): T {
  const [value, setValue] = useState(() => (doc ? read(doc) : fallback))
  useEffect(() => {
    if (!doc) return
    // 文档每次按键都会通知：值没变就不触发重渲染
    let last = ''
    const update = () => {
      const next = read(doc)
      const key = JSON.stringify(next)
      if (key === last) return
      last = key
      setValue(next)
    }
    update()
    return doc.subscribe(update)
    // read 由调用方保证稳定（模块级函数）
  }, [doc])
  return value
}

const readPeers = (doc: InkwellDoc) => doc.peers()
const readVersions = (doc: InkwellDoc) => doc.versions.list()

/** 在线成员（含自己与进程内 Agent） */
export function usePeers(): Peer[] {
  return useDocValue(useInkwellDoc(), readPeers, [])
}

/** 版本列表（新的在前） */
export function useVersions(): Version[] {
  return useDocValue(useInkwellDoc(), readVersions, [])
}

/** 块的作者与时间 */
export function useBlockMeta(id: string | null): (BlockMeta & { createdByUser: ResolvedUser | null; updatedByUser: ResolvedUser | null }) | null {
  const doc = useInkwellDoc()
  const [, force] = useState(0)
  useEffect(() => doc?.subscribe(() => force((n) => n + 1)), [doc])
  if (!doc || !id) return null
  const meta = doc.blockMeta(id)
  return meta ? { ...meta, createdByUser: doc.getUser(meta.createdBy), updatedByUser: doc.getUser(meta.updatedBy) } : null
}

/** 「3 分钟前」 */
export function timeAgo(t: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 45) return '刚刚'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} 分钟前`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} 小时前`
  const d = Math.round(h / 24)
  if (d < 30) return `${d} 天前`
  const date = new Date(t)
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
}
