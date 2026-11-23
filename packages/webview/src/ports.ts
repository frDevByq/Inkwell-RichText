/** 一个双向字符串消息端口：Web 侧 channel 只依赖它，不关心底层是 WebView 还是内存 */
export interface NativePort {
  post(msg: string): void
  /** 订阅来自对端的消息；返回取消订阅函数 */
  onMessage(cb: (msg: string) => void): () => void
}

/** androidx.webkit WebViewCompat.addWebMessageListener 注入的对象 */
interface AndroidBridge {
  postMessage(msg: string): void
  addEventListener?(type: 'message', listener: (e: { data?: unknown }) => void): void
  removeEventListener?(type: 'message', listener: (e: { data?: unknown }) => void): void
  onmessage?: ((e: { data?: unknown }) => void) | null
}

/**
 * Android 原生端口。window[name] 不存在时返回 null（非 WebView 环境，如普通浏览器）。
 * 接收同时兼容 addEventListener 与 onmessage 两种形式。
 */
export function androidPort(name = 'InkwellNative'): NativePort | null {
  const bridge = (globalThis as unknown as Record<string, AndroidBridge | undefined>)[name]
  if (!bridge || typeof bridge.postMessage !== 'function') return null
  return {
    post: (msg) => bridge.postMessage(msg),
    onMessage(cb) {
      const listener = (e: { data?: unknown }) => {
        if (typeof e.data === 'string') cb(e.data)
      }
      if (typeof bridge.addEventListener === 'function') {
        bridge.addEventListener('message', listener)
        return () => bridge.removeEventListener?.('message', listener)
      }
      const prev = bridge.onmessage ?? null
      bridge.onmessage = (e) => {
        prev?.(e)
        listener(e)
      }
      return () => {
        if (bridge.onmessage && bridge.onmessage !== prev) bridge.onmessage = prev
      }
    },
  }
}

/**
 * 内存双端口，用于测试与浏览器开发。投递是异步的（queueMicrotask），与真实 WebView 的时序接近。
 * 返回 [A, B]：A.post 的消息由 B.onMessage 收到，反之亦然。
 */
export function createMockPortPair(): [NativePort, NativePort] {
  // listeners[0] 接收 A 的消息，listeners[1] 接收 B 的消息
  const listeners: [Set<(msg: string) => void>, Set<(msg: string) => void>] = [new Set(), new Set()]
  const make = (self: 0 | 1): NativePort => ({
    post(msg) {
      const target = listeners[self === 0 ? 1 : 0]
      queueMicrotask(() => {
        for (const cb of [...target]) cb(msg)
      })
    },
    onMessage(cb) {
      const set = listeners[self]
      set.add(cb)
      return () => {
        set.delete(cb)
      }
    },
  })
  return [make(0), make(1)]
}
