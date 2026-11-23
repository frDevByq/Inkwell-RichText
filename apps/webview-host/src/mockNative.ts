import { createChannel, parseMessage, type NativePort } from '@inkwell/webview'

/** 浏览器开发用的内存 native：实现 storage.* 与 media.upload，并记录收到的所有事件 */
export interface MockNative {
  /** 请求 Web 端执行 method（如 setContent、getMarkdown） */
  request(method: string, params?: unknown): Promise<unknown>
  /** 订阅 Web 端事件（ready / change / openLink / error） */
  on(name: string, cb: (data: unknown) => void): () => void
  /** 收到的全部事件，按时间顺序 */
  events: { name: string; data: unknown }[]
}

declare global {
  interface Window {
    __inkwellNative?: MockNative
  }
}

/** 挂到 window.__inkwellNative，便于控制台调试与自动化测试 */
export function startMockNative(port: NativePort): MockNative {
  const channel = createChannel(port)
  const logs = new Map<string, string[]>()
  const events: { name: string; data: unknown }[] = []

  channel.handle('storage.load', ({ docId }) => {
    const log = logs.get(docId as string)
    if (!log?.length) return null
    // 与 Android 端约定：返回日志数组，由 web 侧合并
    return [...log]
  })
  channel.handle('storage.save', ({ docId, update }) => {
    const log = logs.get(docId as string) ?? []
    log.push(update as string)
    logs.set(docId as string, log)
  })
  channel.handle('storage.clear', ({ docId }) => {
    logs.delete(docId as string)
  })
  channel.handle('media.upload', ({ type, data }) => {
    // 上传返回 data URL，不落盘
    return { url: `data:${type as string};base64,${data as string}` }
  })

  // 记录所有事件（channel.on 按名订阅，这里直接看原始消息）
  port.onMessage((raw) => {
    const msg = parseMessage(raw)
    if (msg?.kind === 'evt') events.push({ name: msg.name, data: msg.data })
  })

  const native: MockNative = {
    request: (method, params) => channel.request(method, params),
    on: (name, cb) => channel.on(name, cb),
    events,
  }
  window.__inkwellNative = native
  return native
}
