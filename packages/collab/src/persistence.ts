import * as Y from 'yjs'

/** 持久化由宿主注入：组件库只产出 / 消费 Yjs 增量 update */
export interface PersistenceAdapter {
  /** 读取文档的全部状态（已合并的 update）；没有返回 null */
  load(docId: string): Promise<Uint8Array | null>
  /** 追加一条增量 update；适配器自行决定何时合并 */
  save(docId: string, update: Uint8Array): Promise<void>
  /** 删除文档（可选） */
  clear?(docId: string): Promise<void>
}

/** 内存持久化：测试、演示用；同一个适配器实例内可跨文档实例恢复 */
export function memoryPersistence(): PersistenceAdapter {
  const store = new Map<string, Uint8Array[]>()
  return {
    async load(id) {
      const list = store.get(id)
      if (!list?.length) return null
      const merged = Y.mergeUpdates(list)
      store.set(id, [merged])
      return merged
    },
    async save(id, update) {
      const list = store.get(id) ?? []
      list.push(update)
      store.set(id, list)
    },
    async clear(id) {
      store.delete(id)
    },
  }
}

export interface IndexedDBPersistenceOptions {
  /** 数据库名，默认 inkwell */
  name?: string
  /** 读取时 update 条数超过此值就合并成一条，默认 200 */
  compactAfter?: number
}

const STORE = 'updates'

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
}

/**
 * IndexedDB 持久化：每条增量 update 一条记录（键 [docId, 序号]），读取时合并，
 * 条数过多时压缩成一条。
 */
export function indexedDBPersistence({ name = 'inkwell', compactAfter = 200 }: IndexedDBPersistenceOptions = {}): PersistenceAdapter {
  let db: Promise<IDBDatabase> | null = null
  const open = () =>
    (db ??= new Promise((resolve, reject) => {
      const r = indexedDB.open(name, 1)
      r.onupgradeneeded = () => r.result.createObjectStore(STORE)
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    }))
  const range = (id: string) => IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER])
  /** 每个文档的下一个序号；多标签页同时写用时间戳 + 随机数避免撞键 */
  const seq = () => Date.now() * 1000 + Math.floor(Math.random() * 1000)

  return {
    async load(id) {
      const d = await open()
      const tx = d.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      const [keys, values] = await Promise.all([req(store.getAllKeys(range(id))), req(store.getAll(range(id)))])
      if (!values.length) {
        await done(tx)
        return null
      }
      const merged = Y.mergeUpdates(values as Uint8Array[])
      if (values.length > compactAfter) {
        for (const k of keys) store.delete(k)
        store.put(merged, [id, seq()])
      }
      await done(tx)
      return merged
    },
    async save(id, update) {
      const d = await open()
      const tx = d.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(update, [id, seq()])
      await done(tx)
    },
    async clear(id) {
      const d = await open()
      const tx = d.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).delete(range(id))
      await done(tx)
    },
  }
}
