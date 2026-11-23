import type { PersistenceAdapter } from '@inkwell/collab'
import * as Y from 'yjs'
import type { Channel } from './channel'
import { decodeBase64, encodeBase64 } from './protocol'

/**
 * 持久化走原生存储（base64 传输 Yjs update）：
 * - storage.save {docId, update}：原生端把 update 追加到该文档的日志（不合并，Kotlin 端无需 Yjs）；
 * - storage.load {docId}：返回 base64 字符串（单条）或 base64 数组（日志），没有时返回 null；
 *   数组由这里用 Y.mergeUpdates 合并成一条；
 * - storage.clear {docId}：删除该文档全部日志。
 */
export function nativePersistence(channel: Channel): PersistenceAdapter {
  return {
    async load(docId) {
      const result = await channel.request('storage.load', { docId })
      if (result === null || result === undefined) return null
      if (typeof result === 'string') return decodeBase64(result)
      if (Array.isArray(result) && result.every((x): x is string => typeof x === 'string')) {
        if (result.length === 0) return null
        const parts = result.map(decodeBase64)
        return parts.length === 1 ? parts[0]! : Y.mergeUpdates(parts)
      }
      throw new Error('storage.load 应返回 base64 字符串、base64 数组或 null')
    },
    async save(docId, update) {
      await channel.request('storage.save', { docId, update: encodeBase64(update) })
    },
    async clear(docId) {
      await channel.request('storage.clear', { docId })
    },
  }
}

/** 上传走原生：media.upload {name, type, data: base64}，返回 { url } */
export function nativeUploadFile(channel: Channel): (file: File) => Promise<string> {
  return async (file) => {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const result = await channel.request('media.upload', {
      name: file.name,
      type: file.type,
      data: encodeBase64(bytes),
    })
    const url = typeof result === 'object' && result !== null ? (result as { url?: unknown }).url : undefined
    if (typeof url !== 'string') throw new Error('media.upload 应返回 { url: string }')
    return url
  }
}
