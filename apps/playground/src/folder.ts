import { fileSystemAccessIO, inkFolderTransport, type InkwellDoc } from '@inkwell/react'
import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * M6a：把文档接到本机文件夹（File System Access）。
 * 浏览器把修改追加到 `.inkwell/docs/<docId>/<writer>.ink`，并轮询其他写入方（inkwell CLI）的日志，
 * 所以 Claude Code 用 Read / Edit 改 `.md` 再 `inkwell sync` 之后，修改会带动画出现在编辑器里。
 */

export type FolderState =
  | { kind: 'unsupported' }
  | { kind: 'off' }
  /** 上次选过的文件夹，刷新后需要用户点一下重新授权 */
  | { kind: 'prompt'; name: string }
  | { kind: 'on'; name: string }

type DirHandle = FileSystemDirectoryHandle & {
  queryPermission(d: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(d: { mode: 'readwrite' }): Promise<PermissionState>
}

const supported = typeof window !== 'undefined' && 'showDirectoryPicker' in window

// 目录句柄可以结构化克隆，存进 IndexedDB 以便刷新后恢复
const DB = 'inkwell-playground-fs'
const idb = <T,>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore('kv')
    r.onerror = () => reject(r.error)
    r.onsuccess = () => {
      const tx = r.result.transaction('kv', mode)
      const q = f(tx.objectStore('kv'))
      q.onsuccess = () => resolve(q.result)
      q.onerror = () => reject(q.error)
    }
  })
const saveHandle = (h: DirHandle | null) => idb<unknown>('readwrite', (s) => (h ? s.put(h, 'dir') : s.delete('dir')) as IDBRequest<unknown>)
const loadHandle = () => idb<DirHandle | undefined>('readonly', (s) => s.get('dir'))

/** 每个标签页一个写入方：同一个文件只有一个人追加，FS Access 的整文件替换才不会互相覆盖 */
const writer = (() => {
  const saved = sessionStorage.getItem('inkwell-writer')
  if (saved) return saved
  const w = `web-${Math.random().toString(36).slice(2, 10)}`
  sessionStorage.setItem('inkwell-writer', w)
  return w
})()

export function useFolder(doc: InkwellDoc) {
  const [state, setState] = useState<FolderState>(supported ? { kind: 'off' } : { kind: 'unsupported' })
  const off = useRef<(() => void) | null>(null)
  const handle = useRef<DirHandle | null>(null)

  const attach = useCallback(
    (h: DirHandle) => {
      off.current?.()
      handle.current = h
      off.current = doc.connect(inkFolderTransport({ io: fileSystemAccessIO(h), writer }))
      setState({ kind: 'on', name: h.name })
    },
    [doc],
  )

  // 刷新后：已授权则自动接上，否则等用户点按钮
  useEffect(() => {
    if (!supported) return
    let cancelled = false
    void loadHandle().then(async (h) => {
      if (!h || cancelled) return
      handle.current = h
      if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted') attach(h)
      else setState({ kind: 'prompt', name: h.name })
    })
    return () => {
      cancelled = true
      off.current?.()
      off.current = null
    }
  }, [attach])

  const connect = useCallback(async () => {
    try {
      if (state.kind === 'prompt' && handle.current) {
        if ((await handle.current.requestPermission({ mode: 'readwrite' })) === 'granted') attach(handle.current)
        return
      }
      const h = (await (window as unknown as { showDirectoryPicker(o: { mode: 'readwrite' }): Promise<DirHandle> }).showDirectoryPicker({
        mode: 'readwrite',
      })) as DirHandle
      await saveHandle(h)
      attach(h)
    } catch (e) {
      // 用户取消选择
      if ((e as DOMException).name !== 'AbortError') throw e
    }
  }, [attach, state.kind])

  const disconnect = useCallback(async () => {
    off.current?.()
    off.current = null
    handle.current = null
    await saveHandle(null)
    setState({ kind: 'off' })
  }, [])

  return { state, connect, disconnect, docId: doc.id }
}
