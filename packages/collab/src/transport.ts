import type { Awareness } from 'y-protocols/awareness'
import { applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness'
import * as Y from 'yjs'

export interface TransportContext {
  docId: string
  doc: Y.Doc
  awareness: Awareness
}

/** 传输适配器：把文档与 awareness 接到别的对等端上，返回断开函数 */
export interface Transport {
  connect(ctx: TransportContext): () => void
}

type Message =
  | { t: 'sv'; from: number; to?: number; sv: Uint8Array }
  | { t: 'update'; from: number; to?: number; u: Uint8Array }
  | { t: 'aw'; from: number; u: Uint8Array }
  | { t: 'aw?'; from: number }

/**
 * 同源多标签页：BroadcastChannel。
 * 连上时广播状态向量，其他标签页回复缺失的 update，并回送自己的状态向量，
 * 让新标签页把连接前的本地修改也补给它们（双向同步）；之后增量广播。awareness 同理。
 */
export function broadcastChannelTransport({ prefix = 'inkwell' }: { prefix?: string } = {}): Transport {
  return {
    connect({ docId, doc, awareness }) {
      if (typeof BroadcastChannel === 'undefined') return () => {}
      const bc = new BroadcastChannel(`${prefix}:${docId}`)
      const me = doc.clientID
      const origin = { transport: 'broadcast' }
      const post = (m: Message) => bc.postMessage(m)

      bc.onmessage = (e: MessageEvent<Message>) => {
        const m = e.data
        if (m.from === me) return
        switch (m.t) {
          case 'sv':
            if (m.to != null && m.to !== me) break
            post({ t: 'update', from: me, to: m.from, u: Y.encodeStateAsUpdate(doc, m.sv) })
            // 广播的握手：回送状态向量，对方补发我们缺的部分（定向的不再回送，避免往复）
            if (m.to == null) post({ t: 'sv', from: me, to: m.from, sv: Y.encodeStateVector(doc) })
            break
          case 'update':
            if (m.to == null || m.to === me) Y.applyUpdate(doc, m.u, origin)
            break
          case 'aw':
            applyAwarenessUpdate(awareness, m.u, origin)
            break
          case 'aw?':
            post({ t: 'aw', from: me, u: encodeAwarenessUpdate(awareness, [...awareness.getStates().keys()]) })
            break
        }
      }

      const onUpdate = (u: Uint8Array, o: unknown) => {
        if (o !== origin) post({ t: 'update', from: me, u })
      }
      const onAwareness = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, o: unknown) => {
        if (o === origin) return
        const changed = [...added, ...updated, ...removed]
        if (changed.length) post({ t: 'aw', from: me, u: encodeAwarenessUpdate(awareness, changed) })
      }
      doc.on('update', onUpdate)
      awareness.on('update', onAwareness)
      post({ t: 'sv', from: me, sv: Y.encodeStateVector(doc) })
      post({ t: 'aw?', from: me })
      post({ t: 'aw', from: me, u: encodeAwarenessUpdate(awareness, [...awareness.getStates().keys()]) })

      const bye = () => {
        // 本标签页托管的状态（自己与进程内 Agent）一并下线
        const mine = [...awareness.getStates().keys()].filter((c) => !remote.has(c))
        post({ t: 'aw', from: me, u: encodeAwarenessUpdate(awareness, mine, new Map(mine.map((c) => [c, null]) as never)) })
      }
      // 记录来自其他标签页的 clientID，下线时只撤自己的
      const remote = new Set<number>()
      const track = ({ added, updated }: { added: number[]; updated: number[] }, o: unknown) => {
        if (o === origin) for (const c of [...added, ...updated]) remote.add(c)
      }
      awareness.on('update', track)
      window.addEventListener('pagehide', bye)

      return () => {
        window.removeEventListener('pagehide', bye)
        bye()
        doc.off('update', onUpdate)
        awareness.off('update', onAwareness)
        awareness.off('update', track)
        removeAwarenessStates(awareness, [...remote], origin)
        bc.close()
      }
    },
  }
}
