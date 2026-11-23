/**
 * Native ⇄ Web 消息协议 v1。每条消息是一个 JSON 字符串。
 *
 * - req：一方请求另一方执行 method，携带 id；
 * - res：对 req 的应答，id 相同，result 或 error 二选一；
 * - evt：单向事件，无应答。
 */
export const PROTOCOL_VERSION = 1

export interface RequestMessage {
  v: typeof PROTOCOL_VERSION
  kind: 'req'
  id: string
  method: string
  params?: unknown
}

export interface ResponseMessage {
  v: typeof PROTOCOL_VERSION
  kind: 'res'
  id: string
  result?: unknown
  error?: { message: string; code?: string }
}

export interface EventMessage {
  v: typeof PROTOCOL_VERSION
  kind: 'evt'
  name: string
  data?: unknown
}

export type Message = RequestMessage | ResponseMessage | EventMessage

const CHUNK = 0x8000

/** Uint8Array → base64。分块拼接，避免大数组时 String.fromCharCode(...spread) 栈溢出 */
export function encodeBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

/** base64 → Uint8Array */
export function decodeBase64(text: string): Uint8Array {
  const binary = atob(text)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** 解析一条消息；非法（非 JSON、版本不符、字段缺失）返回 null，不抛错 */
export function parseMessage(raw: unknown): Message | null {
  if (typeof raw !== 'string') return null
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isObject(data) || data.v !== PROTOCOL_VERSION) return null
  switch (data.kind) {
    case 'req':
      if (typeof data.id !== 'string' || typeof data.method !== 'string') return null
      return data as unknown as RequestMessage
    case 'res': {
      if (typeof data.id !== 'string') return null
      const err = data.error
      if (err !== undefined && (!isObject(err) || typeof err.message !== 'string')) return null
      return data as unknown as ResponseMessage
    }
    case 'evt':
      if (typeof data.name !== 'string') return null
      return data as unknown as EventMessage
    default:
      return null
  }
}
