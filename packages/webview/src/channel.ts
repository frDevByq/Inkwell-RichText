import { type NativePort } from './ports'
import { type EventMessage, parseMessage, PROTOCOL_VERSION, type RequestMessage, type ResponseMessage } from './protocol'

export interface ChannelOptions {
  /** 发出请求后等待应答的超时，毫秒，默认 15000 */
  timeout?: number
}

/** 对端返回的错误（res.error） */
export class RpcError extends Error {
  readonly code: string | undefined
  constructor(message: string, code?: string) {
    super(message)
    this.name = 'RpcError'
    this.code = code
  }
}

/**
 * 对端调用的方法。params 来自对端，类型未知：使用方自行校验。
 * 类型取 any 是为了让 handler 里可以直接解构。
 */
export type Handler = (params: any) => unknown | Promise<unknown>

export interface Channel {
  /** 请求对端执行 method，返回 result；超时或对端报错时 reject */
  request(method: string, params?: unknown): Promise<unknown>
  /** 注册本端可被对端调用的方法；返回注销函数 */
  handle(method: string, fn: Handler): () => void
  /** 发送单向事件 */
  emit(name: string, data?: unknown): void
  /** 订阅对端事件；返回取消订阅函数 */
  on(name: string, cb: (data: unknown) => void): () => void
  /** 取消端口订阅，reject 所有挂起请求，之后的请求直接 reject */
  dispose(): void
}

interface Pending {
  resolve: (value: unknown) => void
  reject: (reason: unknown) => void
  timer: ReturnType<typeof setTimeout>
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function createChannel(port: NativePort, { timeout = 15000 }: ChannelOptions = {}): Channel {
  const pending = new Map<string, Pending>()
  const handlers = new Map<string, Handler>()
  const listeners = new Map<string, Set<(data: unknown) => void>>()
  let seq = 0
  let disposed = false

  const send = (msg: object) => port.post(JSON.stringify({ v: PROTOCOL_VERSION, ...msg }))

  const respond = async (req: RequestMessage) => {
    const fn = handlers.get(req.method)
    if (!fn) {
      send({ kind: 'res', id: req.id, error: { message: `未注册的方法: ${req.method}`, code: 'not_found' } })
      return
    }
    try {
      const result = await fn(req.params)
      send({ kind: 'res', id: req.id, result: result ?? null })
    } catch (err) {
      send({ kind: 'res', id: req.id, error: { message: errorMessage(err), code: 'handler_error' } })
    }
  }

  const settle = (res: ResponseMessage) => {
    const p = pending.get(res.id)
    if (!p) return
    pending.delete(res.id)
    clearTimeout(p.timer)
    if (res.error) p.reject(new RpcError(res.error.message, res.error.code))
    else p.resolve(res.result)
  }

  const dispatchEvent = (evt: EventMessage) => {
    for (const cb of [...(listeners.get(evt.name) ?? [])]) {
      try {
        cb(evt.data)
      } catch (err) {
        console.error(`[inkwell] 事件 ${evt.name} 处理失败`, err)
      }
    }
  }

  const unsubscribe = port.onMessage((raw) => {
    const msg = parseMessage(raw)
    if (!msg) return
    switch (msg.kind) {
      case 'req':
        void respond(msg)
        break
      case 'res':
        settle(msg)
        break
      case 'evt':
        dispatchEvent(msg)
        break
    }
  })

  return {
    request(method, params) {
      if (disposed) return Promise.reject(new Error('channel 已销毁'))
      const id = `w${++seq}`
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new Error(`请求 ${method} 超时（${timeout}ms）`))
        }, timeout)
        pending.set(id, { resolve, reject, timer })
        try {
          const req: Omit<RequestMessage, 'v'> = { kind: 'req', id, method, params }
          send(req)
        } catch (err) {
          pending.delete(id)
          clearTimeout(timer)
          reject(err)
        }
      })
    },

    handle(method, fn) {
      handlers.set(method, fn)
      return () => {
        if (handlers.get(method) === fn) handlers.delete(method)
      }
    },

    emit(name, data) {
      if (disposed) return
      send({ kind: 'evt', name, data })
    },

    on(name, cb) {
      let set = listeners.get(name)
      if (!set) listeners.set(name, (set = new Set()))
      set.add(cb)
      return () => {
        set?.delete(cb)
      }
    },

    dispose() {
      if (disposed) return
      disposed = true
      unsubscribe()
      for (const [id, p] of pending) {
        clearTimeout(p.timer)
        p.reject(new Error('channel 已销毁'))
        pending.delete(id)
      }
      handlers.clear()
      listeners.clear()
    },
  }
}
