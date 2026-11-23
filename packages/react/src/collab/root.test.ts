import 'fake-indexeddb/auto'
import { createInkwellDoc, memoryPersistence } from '@inkwell/collab'
import { act, createElement, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { Root, type InkwellHandle } from '../Root'
import { CommentRail } from './CommentRail'
import { Content } from '../Content'
import type { MentionEvent } from '@inkwell/collab'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as never
})

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const c of cleanup.splice(0)) c()
})

const tick = (ms = 0) => act(() => new Promise((r) => setTimeout(r, ms)))

async function mount(props: Parameters<typeof Root>[0]) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  const ref = createRef<InkwellHandle>()
  await act(async () => root.render(createElement(Root, { ...props, ref })))
  ;(mount as { el?: HTMLElement }).el = el
  cleanup.push(() => {
    act(() => root.unmount())
    el.remove()
  })
  await tick(10)
  return ref.current!
}

describe('Root + InkwellDoc', () => {
  it('defaultValue 作为种子写入；Agent 加入、写入；版本恢复', async () => {
    const doc = createInkwellDoc({ id: 'r', autoVersion: false, persistence: memoryPersistence() })
    cleanup.push(() => doc.destroy())
    const h = await mount({ doc, user: { id: 'u_1', name: '甲' }, defaultValue: '# 标题\n\n正文' })
    expect(h.getMarkdown()).toBe('# 标题\n\n正文\n')
    expect(doc.getUser('u_1')?.name).toBe('甲')

    const agent = h.agents.join({ id: 'a_1', name: '助手' })
    cleanup.unshift(() => agent.leave())
    await act(async () => {
      agent.apply([{ op: 'insert', after: 'end', markdown: '助手写的' }])
    })
    expect(h.getMarkdown()).toBe('# 标题\n\n正文\n\n助手写的\n')
    // Agent 首次写入前自动留了版本
    const v = doc.versions.list()[0]!
    expect(v.label).toBe('助手 修改前')
    expect(v.by).toBe('a_1')

    const diff = h.versions!.diffVersion(v.id)
    expect(diff.filter((c) => c.type === 'added').map((c) => c.after)).toEqual(['助手写的'])
    await act(async () => h.versions!.restoreVersion(v.id))
    expect(h.getMarkdown()).toBe('# 标题\n\n正文\n')
    expect(doc.versions.list()[0]!.label).toBe('恢复前')
  })

  it('不传 doc 时行为不变', async () => {
    const h = await mount({ defaultValue: '段落' })
    expect(h.doc).toBeNull()
    expect(h.getMarkdown()).toBe('段落\n')
    expect(() => h.agents.join({ id: 'a', name: 'a' })).toThrow()
  })

  it('评论：块 API 写入、批注栏渲染、@ 触发 onMention、导出', async () => {
    globalThis.ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    } as never
    const doc = createInkwellDoc({ id: 'c', autoVersion: false })
    cleanup.push(() => doc.destroy())
    const mentions: MentionEvent[] = []
    const h = await mount({
      doc,
      user: { id: 'u_1', name: '甲' },
      defaultValue: '第一段\n\n第二段有个词',
      onMention: (e) => mentions.push(e),
      children: [createElement(Content, { key: 'c' }), createElement(CommentRail, { key: 'r' })],
    })
    const agent = h.agents.join({ id: 'a_1', name: '助手' })
    cleanup.unshift(() => agent.leave())
    const id = /<!-- @(b_\w+) -->\n第二段/.exec(h.blocks.read())![1]!
    let tid = ''
    await act(async () => {
      tid = h.blocks.apply([{ op: 'comment', anchor: { id, quote: '有个词' }, body: '@助手 看一下' }]).ids[0]![0]!
    })
    await tick(10)
    const t = doc.comments.get(tid)!
    expect(t).toMatchObject({ createdBy: 'u_1', anchor: { quote: '有个词', block: id } })
    expect(mentions.map((e) => e.user.id)).toEqual(['a_1'])

    const el = (mount as { el?: HTMLElement }).el!
    expect(el.querySelector('.ink-comment')?.textContent).toBe('有个词')
    expect(el.textContent).toContain('@助手 看一下')

    await act(async () => {
      agent.reply(tid, '好的')
    })
    expect(el.textContent).toContain('好的')
    const md = h.getMarkdown({ comments: true })
    expect(md).toContain(`:::thread{id=${tid} block=${id} quote="有个词"}`)
    expect(md).toContain('**助手**')
    expect(h.getMarkdown()).not.toContain('comments')
  })
})
