import { blockIdKey, type ResolvedMotion } from '@inkwell/core'
import { Extension } from '@tiptap/core'
import Collaboration from '@tiptap/extension-collaboration'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { absolutePositionToRelativePosition, ySyncPluginKey } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { InkComments } from './commentsExtension'
import type { InkwellDoc } from './doc'
import { blocksInRanges, changedRanges } from './touched'
import { authorSegments } from './ywalk'

export interface InkCollabOptions {
  doc: InkwellDoc | null
  getMotion: () => ResolvedMotion
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    inkCollab: {
      /** 作者视图：片段按作者身份色加淡底 */
      setAuthorView: (on: boolean) => ReturnType
    }
  }
}

export const authorViewKey = new PluginKey<{ on: boolean; set: DecorationSet }>('inkAuthorView')
export const remoteFlashKey = new PluginKey<DecorationSet>('inkRemoteFlash')

const isRemote = (tr: Transaction) => {
  const m = tr.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean; isUndoRedoOperation?: boolean } | undefined
  return !!m?.isChangeOrigin
}

/** 远端事务的实际插入区间（y-tiptap 以整块替换的形式到达） */
function insertedByDiff(tr: Transaction): [number, number] | null {
  const a = tr.before.content
  const b = tr.doc.content
  const from = a.findDiffStart(b)
  if (from == null) return null
  const { a: endA, b: endB } = a.findDiffEnd(b)!
  const to = endB + Math.max(0, from - Math.min(endA, endB))
  return to > from ? [from, to] : null
}

const fmtTime = (t: number) => {
  const d = new Date(t)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}-${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/**
 * 编辑器接入 InkwellDoc：
 * - Collaboration（y-tiptap 同步 + 只撤销自己的修改）；
 * - 本地修改记块级作者与时间；
 * - 把选区发布到 awareness（远端光标由 React 层绘制）；
 * - 远端 / Agent 写入的片段用身份色闪一下；
 * - 作者视图；
 * - 评论高亮（InkComments）。
 */
export const InkCollab = Extension.create<InkCollabOptions>({
  name: 'inkCollab',

  addOptions() {
    return { doc: null, getMotion: () => ({}) as ResolvedMotion }
  },

  addExtensions() {
    const { doc } = this.options
    if (!doc) throw new Error('InkCollab 需要 doc')
    return [Collaboration.configure({ fragment: doc.fragment }), InkComments.configure({ doc })]
  },

  addCommands() {
    return {
      setAuthorView:
        (on) =>
        ({ tr, dispatch }) => {
          if (dispatch) tr.setMeta(authorViewKey, { on }).setMeta('addToHistory', false)
          return true
        },
    }
  },

  addProseMirrorPlugins() {
    const doc = this.options.doc!
    const { getMotion } = this.options

    /** 某个 clientID 写的文字由谁写：自己（本编辑器）返回 null */
    const authorOf = (client: number) => (client === doc.ydoc.clientID ? null : doc.clientInfo(client))

    /* 块级作者 ------------------------------------------------------- */
    let dirty: [number, number][] = []
    const metaPlugin = new Plugin({
      state: {
        init: () => null,
        apply(tr) {
          if (dirty.length) dirty = dirty.map(([f, t]) => [tr.mapping.map(f, -1), tr.mapping.map(t, 1)])
          if (tr.docChanged && !isRemote(tr) && !tr.getMeta(blockIdKey)) dirty.push(...changedRanges(tr))
          return null
        },
      },
      view: () => ({
        update(view) {
          if (!dirty.length) return
          const ranges = dirty
          dirty = []
          doc.touchBlocks(blocksInRanges(view.state.doc, ranges))
        },
      }),
    })

    /* 光标发布 ------------------------------------------------------- */
    const cursorPlugin = new Plugin({
      view(view) {
        let last = ''
        const publish = () => {
          const sync = ySyncPluginKey.getState(view.state)
          if (!sync?.binding) return
          let cursor: { anchor: unknown; head: unknown } | null = null
          if (view.hasFocus()) {
            const { anchor, head } = view.state.selection
            try {
              cursor = {
                anchor: Y.relativePositionToJSON(absolutePositionToRelativePosition(anchor, sync.type, sync.binding.mapping)),
                head: Y.relativePositionToJSON(absolutePositionToRelativePosition(head, sync.type, sync.binding.mapping)),
              }
            } catch {
              cursor = null
            }
          }
          const key = JSON.stringify(cursor)
          if (key === last) return
          last = key
          doc.awareness.setLocalStateField('cursor', cursor)
        }
        const onFocus = () => publish()
        view.dom.addEventListener('focus', onFocus)
        view.dom.addEventListener('blur', onFocus)
        return {
          update: (v, prev) => {
            if (!v.state.selection.eq(prev.selection) || !v.state.doc.eq(prev.doc)) publish()
          },
          destroy: () => {
            view.dom.removeEventListener('focus', onFocus)
            view.dom.removeEventListener('blur', onFocus)
            doc.awareness.setLocalStateField('cursor', null)
          },
        }
      },
    })

    /* 远端写入闪烁 --------------------------------------------------- */
    let flashSeq = 0
    let pendingFlash: [number, number][] = []
    const flashPlugin = new Plugin<DecorationSet>({
      key: remoteFlashKey,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, set) {
          set = set.map(tr.mapping, tr.doc)
          if (pendingFlash.length) pendingFlash = pendingFlash.map(([f, t]) => [tr.mapping.map(f, 1), tr.mapping.map(t, -1)])
          const meta = tr.getMeta(remoteFlashKey) as { add?: Decoration[]; remove?: number } | undefined
          if (meta?.add) set = set.add(tr.doc, meta.add)
          if (meta?.remove != null) set = set.remove(set.find(undefined, undefined, (s) => s.flash === meta.remove))
          const m = tr.getMeta(ySyncPluginKey) as { isUndoRedoOperation?: boolean } | undefined
          if (isRemote(tr) && !m?.isUndoRedoOperation && getMotion().enabled) {
            const r = insertedByDiff(tr)
            if (r) pendingFlash.push(r)
          }
          return set
        },
      },
      props: { decorations: (s) => remoteFlashKey.getState(s) },
      view: () => {
        const timers = new Set<ReturnType<typeof setTimeout>>()
        return {
          update(view) {
            if (!pendingFlash.length) return
            const ranges = pendingFlash.filter(([f, t]) => t > f)
            pendingFlash = []
            const walk = authorSegments(doc.fragment, view.state.schema)
            if (!walk || walk.size !== view.state.doc.content.size) return
            const id = ++flashSeq
            const m = getMotion()
            const ms = Math.round(1400 * m.timeScale)
            const decos: Decoration[] = []
            for (const s of walk.segments) {
              for (const [f, t] of ranges) {
                const from = Math.max(f, s.from)
                const to = Math.min(t, s.to)
                if (to <= from) continue
                const who = authorOf(s.client)
                if (!who) continue
                decos.push(
                  Decoration.inline(from, to, { class: 'ink-flash', style: `--ink-flash:${who.user.color};--ink-flash-dur:${ms}ms` }, { flash: id }),
                )
              }
            }
            if (!decos.length) return
            queueMicrotask(() => {
              if (view.isDestroyed) return
              view.dispatch(view.state.tr.setMeta(remoteFlashKey, { add: decos }).setMeta('addToHistory', false))
            })
            const t = setTimeout(() => {
              timers.delete(t)
              if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(remoteFlashKey, { remove: id }).setMeta('addToHistory', false))
            }, ms + 50)
            timers.add(t)
          },
          destroy() {
            for (const t of timers) clearTimeout(t)
          },
        }
      },
    })

    /* 作者视图 ------------------------------------------------------- */
    const authorDecos = (view: EditorView): DecorationSet | null => {
      const walk = authorSegments(doc.fragment, view.state.schema)
      if (!walk || walk.size !== view.state.doc.content.size) return null
      const decos: Decoration[] = []
      for (const s of walk.segments) {
        const info = doc.clientInfo(s.client)
        if (!info) continue
        const { user, client } = info
        const kind = user.kind === 'agent' ? ' · Agent' : ''
        decos.push(
          Decoration.inline(s.from, s.to, {
            class: 'ink-author',
            style: `--ink-author:${user.color}`,
            title: `${user.name}${kind} · ${fmtTime(client.start)}${client.last - client.start > 60_000 ? ` – ${fmtTime(client.last)}` : ''}`,
          }),
        )
      }
      return DecorationSet.create(view.state.doc, decos)
    }
    const authorPlugin = new Plugin<{ on: boolean; set: DecorationSet }>({
      key: authorViewKey,
      state: {
        init: () => ({ on: false, set: DecorationSet.empty }),
        apply(tr, s) {
          const meta = tr.getMeta(authorViewKey) as { on?: boolean; set?: DecorationSet } | undefined
          let { on, set } = s
          if (meta?.on !== undefined) {
            on = meta.on
            if (!on) set = DecorationSet.empty
          }
          if (meta?.set && on) set = meta.set
          else if (tr.docChanged) set = set.map(tr.mapping, tr.doc)
          return on === s.on && set === s.set ? s : { on, set }
        },
      },
      props: { decorations: (s) => authorViewKey.getState(s)?.set },
      view: () => {
        let timer: ReturnType<typeof setTimeout> | undefined
        return {
          update(view, prev) {
            const cur = authorViewKey.getState(view.state)!
            const was = authorViewKey.getState(prev)!
            if (!cur.on) return
            const turnedOn = !was.on
            if (!turnedOn && view.state.doc.eq(prev.doc)) return
            clearTimeout(timer)
            timer = setTimeout(
              () => {
                if (view.isDestroyed || !authorViewKey.getState(view.state)?.on) return
                const set = authorDecos(view)
                if (set) view.dispatch(view.state.tr.setMeta(authorViewKey, { set }).setMeta('addToHistory', false))
              },
              turnedOn ? 0 : 150,
            )
          },
          destroy: () => clearTimeout(timer),
        }
      },
    })

    return [metaPlugin, cursorPlugin, flashPlugin, authorPlugin]
  },
})
