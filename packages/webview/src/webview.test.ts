import { afterEach, describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import { createChannel, RpcError } from './channel'
import { nativePersistence, nativeUploadFile } from './adapters'
import { androidPort, createMockPortPair } from './ports'
import { decodeBase64, encodeBase64, parseMessage } from './protocol'

/** 模拟 native 端：实现 storage.* 与 media.upload，内存存储 */
function fakeNative(port: ReturnType<typeof createMockPortPair>[1]) {
  const channel = createChannel(port)
  // 与 Android 端约定一致：save 追加日志，load 返回日志数组
  const docs = new Map<string, string[]>()
  const uploads: { name: string; type: string; size: number }[] = []
  channel.handle('storage.load', ({ docId }) => {
    const log = docs.get(docId as string)
    return log && log.length ? [...log] : null
  })
  channel.handle('storage.save', ({ docId, update }) => {
    const log = docs.get(docId as string) ?? []
    log.push(update as string)
    docs.set(docId as string, log)
  })
  channel.handle('storage.clear', ({ docId }) => {
    docs.delete(docId as string)
  })
  channel.handle('media.upload', ({ name, type, data }) => {
    const size = decodeBase64(data as string).length
    uploads.push({ name: name as string, type: type as string, size })
    return { url: `https://native.test/${name as string}` }
  })
  return { channel, docs, uploads }
}

function pair() {
  const [a, b] = createMockPortPair()
  const web = createChannel(a)
  const native = fakeNative(b)
  return { web, native }
}

afterEach(() => {
  vi.useRealTimers()
  delete (globalThis as Record<string, unknown>).InkwellNative
})

describe('base64', () => {
  it('往返小数组', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255])
    expect(decodeBase64(encodeBase64(bytes))).toEqual(bytes)
    expect(encodeBase64(new Uint8Array())).toBe('')
  })

  it('往返超过 100KB 的数据（分块编码不爆栈）', () => {
    const bytes = new Uint8Array(300 * 1024)
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31) & 0xff
    const text = encodeBase64(bytes)
    expect(text.length).toBe(Math.ceil(bytes.length / 3) * 4)
    expect(decodeBase64(text)).toEqual(bytes)
  })
})

describe('parseMessage', () => {
  it('非字符串、非 JSON、版本不符都返回 null', () => {
    expect(parseMessage(123)).toBeNull()
    expect(parseMessage(undefined)).toBeNull()
    expect(parseMessage('{not json')).toBeNull()
    expect(parseMessage(JSON.stringify({ v: 2, kind: 'evt', name: 'x' }))).toBeNull()
    expect(parseMessage('null')).toBeNull()
    expect(parseMessage('[]')).toBeNull()
  })

  it('字段缺失或类型错误返回 null', () => {
    expect(parseMessage(JSON.stringify({ v: 1, kind: 'req', id: 'a' }))).toBeNull()
    expect(parseMessage(JSON.stringify({ v: 1, kind: 'res' }))).toBeNull()
    expect(parseMessage(JSON.stringify({ v: 1, kind: 'res', id: 'a', error: 'boom' }))).toBeNull()
    expect(parseMessage(JSON.stringify({ v: 1, kind: 'evt' }))).toBeNull()
    expect(parseMessage(JSON.stringify({ v: 1, kind: 'other' }))).toBeNull()
  })

  it('合法消息原样返回', () => {
    const req = { v: 1, kind: 'req', id: 'a', method: 'getMarkdown' }
    const res = { v: 1, kind: 'res', id: 'a', result: 'x' }
    const evt = { v: 1, kind: 'evt', name: 'change', data: { markdown: '' } }
    expect(parseMessage(JSON.stringify(req))).toEqual(req)
    expect(parseMessage(JSON.stringify(res))).toEqual(res)
    expect(parseMessage(JSON.stringify(evt))).toEqual(evt)
  })
})

describe('channel', () => {
  it('request / response 往返', async () => {
    const { web, native } = pair()
    native.channel.handle('echo', (params) => ({ got: params }))
    await expect(web.request('echo', { a: 1 })).resolves.toEqual({ got: { a: 1 } })
    // 反向也成立
    web.handle('ping', () => 'pong')
    await expect(native.channel.request('ping')).resolves.toBe('pong')
  })

  it('异步 handler 的结果同样返回', async () => {
    const { web, native } = pair()
    native.channel.handle('slow', async () => {
      await Promise.resolve()
      return 42
    })
    await expect(web.request('slow')).resolves.toBe(42)
  })

  it('未注册的方法返回 not_found', async () => {
    const { web } = pair()
    const err = await web.request('nope').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(RpcError)
    expect((err as RpcError).code).toBe('not_found')
  })

  it('handler 抛错时对端收到 error', async () => {
    const { web, native } = pair()
    native.channel.handle('boom', () => {
      throw new Error('炸了')
    })
    const err = await web.request('boom').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(RpcError)
    expect((err as RpcError).message).toBe('炸了')
    expect((err as RpcError).code).toBe('handler_error')
  })

  it('request 超时后 reject', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const [a] = createMockPortPair()
    const web = createChannel(a, { timeout: 1000 })
    const p = web.request('nobody-home')
    const assertion = expect(p).rejects.toThrow('超时')
    await vi.advanceTimersByTimeAsync(1000)
    await assertion
  })

  it('dispose 时 reject 挂起的请求，之后的请求直接 reject', async () => {
    const [a] = createMockPortPair()
    const web = createChannel(a, { timeout: 60000 })
    const p = web.request('hang')
    web.dispose()
    await expect(p).rejects.toThrow('已销毁')
    await expect(web.request('after')).rejects.toThrow('已销毁')
  })

  it('事件：emit 到达对端，on 可取消订阅', async () => {
    const { web, native } = pair()
    const seen: unknown[] = []
    const off = native.channel.on('change', (data) => seen.push(data))
    web.emit('change', { markdown: '# a' })
    await Promise.resolve()
    await Promise.resolve()
    expect(seen).toEqual([{ markdown: '# a' }])
    off()
    web.emit('change', { markdown: '# b' })
    await Promise.resolve()
    await Promise.resolve()
    expect(seen).toHaveLength(1)
  })

  it('单个事件监听抛错不影响其他监听', async () => {
    const { web, native } = pair()
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const after = vi.fn()
    native.channel.on('x', () => {
      throw new Error('bad')
    })
    native.channel.on('x', after)
    web.emit('x', 1)
    await Promise.resolve()
    await Promise.resolve()
    expect(after).toHaveBeenCalledWith(1)
    expect(errSpy).toHaveBeenCalled()
    errSpy.mockRestore()
  })

  it('handle 的注销函数只移除自己注册的 handler', async () => {
    const { web, native } = pair()
    const off = native.channel.handle('m', () => 1)
    off()
    await expect(web.request('m')).rejects.toMatchObject({ code: 'not_found' })
  })
})

describe('androidPort', () => {
  it('不存在桥对象时返回 null', () => {
    expect(androidPort()).toBeNull()
  })

  it('存在桥对象时 post 调用 postMessage，并能接收 message 事件', () => {
    const listeners: ((e: { data?: unknown }) => void)[] = []
    const posted: string[] = []
    ;(globalThis as Record<string, unknown>).InkwellNative = {
      postMessage: (m: string) => posted.push(m),
      addEventListener: (_: 'message', l: (e: { data?: unknown }) => void) => listeners.push(l),
      removeEventListener: () => {},
    }
    const port = androidPort()
    expect(port).not.toBeNull()
    port!.post('hi')
    expect(posted).toEqual(['hi'])
    const got: string[] = []
    port!.onMessage((m) => got.push(m))
    listeners.forEach((l) => l({ data: 'from native' }))
    expect(got).toEqual(['from native'])
  })
})

describe('nativePersistence / nativeUploadFile', () => {
  it('save 后 load 能取回同样的字节（含大数据，单条日志）', async () => {
    const { web, native } = pair()
    const persistence = nativePersistence(web)
    expect(await persistence.load('doc1')).toBeNull()

    const update = new Uint8Array(150 * 1024)
    for (let i = 0; i < update.length; i++) update[i] = (i * 7) & 0xff
    await persistence.save('doc1', update)
    expect(native.docs.get('doc1')).toEqual([encodeBase64(update)])

    expect(await persistence.load('doc1')).toEqual(update)

    await persistence.clear?.('doc1')
    expect(await persistence.load('doc1')).toBeNull()
  })

  it('多条增量日志由 load 合并，恢复出的文档内容完整', async () => {
    const { web } = pair()
    const persistence = nativePersistence(web)
    const src = new Y.Doc()
    const text = src.getText('t')
    const updates: Uint8Array[] = []
    src.on('update', (u: Uint8Array) => updates.push(u))
    text.insert(0, '你好')
    text.insert(2, ', world')
    text.delete(0, 1)
    for (const u of updates) await persistence.save('doc2', u)

    const restored = new Y.Doc()
    const merged = await persistence.load('doc2')
    expect(merged).not.toBeNull()
    Y.applyUpdate(restored, merged!)
    expect(restored.getText('t').toString()).toBe(text.toString())
  })

  it('nativeUploadFile 把文件以 base64 交给 media.upload，返回 url', async () => {
    const { web, native } = pair()
    const upload = nativeUploadFile(web)
    const file = new File([new Uint8Array([1, 2, 3, 4])], 'a.png', { type: 'image/png' })
    await expect(upload(file)).resolves.toBe('https://native.test/a.png')
    expect(native.uploads).toEqual([{ name: 'a.png', type: 'image/png', size: 4 }])
  })
})
