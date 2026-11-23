import { isSettled, type SpringState, stepSpring } from '@inkwell/core'
import type { Peer } from '@inkwell/collab'
import { relativePositionToAbsolutePosition, ySyncPluginKey } from '@tiptap/y-tiptap'
import { useEffect, useRef } from 'react'
import * as Y from 'yjs'
import { useInkwell } from '../context'
import { usePeers } from './hooks'
import s from './Collab.module.css'

/** 远端（其他标签页、Agent）光标：弹簧跟随，移动或输入时显示名字 */
export function RemoteCarets({ host }: { host: HTMLElement }) {
  const peers = usePeers().filter((p) => !p.self && p.cursor)
  return (
    <>
      {peers.map((p) => (
        <RemoteCaret key={p.clientID} peer={p} host={host} />
      ))}
    </>
  )
}

function RemoteCaret({ peer, host }: { peer: Peer; host: HTMLElement }) {
  const { editor, motion } = useInkwell()
  const ref = useRef<HTMLDivElement>(null)
  const label = useRef<HTMLDivElement>(null)
  const peerRef = useRef(peer)
  peerRef.current = peer
  const motionRef = useRef(motion)
  motionRef.current = motion
  const kickRef = useRef<() => void>(() => {})

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const view = editor.view
    const sx: SpringState = { x: 0, v: 0 }
    const sy: SpringState = { x: 0, v: 0 }
    const sh: SpringState = { x: 0, v: 0 }
    let raf = 0
    let last = 0
    let until = 0
    let shown = false
    let quiet: ReturnType<typeof setTimeout> | undefined

    const measure = () => {
      const cursor = peerRef.current.cursor
      const sync = ySyncPluginKey.getState(view.state)
      if (!cursor || !sync?.binding || editor.isDestroyed) return null
      try {
        const rel = Y.createRelativePositionFromJSON(cursor.head)
        const pos = relativePositionToAbsolutePosition(sync.doc, sync.type, rel, sync.binding.mapping)
        if (pos == null) return null
        const c = view.coordsAtPos(Math.min(pos, view.state.doc.content.size))
        const hr = host.getBoundingClientRect()
        return { x: c.left - hr.left, y: c.top - hr.top, h: Math.max(c.bottom - c.top, 8) }
      } catch {
        return null
      }
    }

    const frame = (now: number) => {
      raf = 0
      const m = motionRef.current
      const t = measure()
      let settled = true
      if (!t) {
        shown = false
        el.removeAttribute('data-visible')
      } else {
        if (!shown || !m.enabled) {
          sx.x = t.x
          sy.x = t.y
          sh.x = t.h
          sx.v = sy.v = sh.v = 0
        } else {
          const dt = last ? Math.min((now - last) / 1000, 1 / 20) : 1 / 60
          stepSpring(sx, t.x, m.caret, dt)
          stepSpring(sy, t.y, m.caret, dt)
          stepSpring(sh, t.h, m.caret, dt)
          settled = isSettled(sx, t.x, 0.1) && isSettled(sy, t.y, 0.1) && isSettled(sh, t.h, 0.1)
        }
        shown = true
        el.style.height = `${sh.x}px`
        el.style.transform = `translate3d(${sx.x}px, ${sy.x}px, 0)`
        el.setAttribute('data-visible', '')
      }
      last = now
      if (now < until || !settled) raf = requestAnimationFrame(frame)
    }

    const kick = () => {
      until = performance.now() + 600 * motionRef.current.timeScale
      if (!raf) {
        last = 0
        raf = requestAnimationFrame(frame)
      }
    }
    kickRef.current = () => {
      kick()
      // 移动时显示名字，停下 2.5s 后收起（输入中常显）
      label.current?.setAttribute('data-show', '')
      clearTimeout(quiet)
      quiet = setTimeout(() => {
        if (!peerRef.current.typing) label.current?.removeAttribute('data-show')
      }, 2500)
    }
    editor.on('transaction', kick)
    window.addEventListener('resize', kick)
    window.addEventListener('scroll', kick, true)
    const ro = new ResizeObserver(kick)
    ro.observe(host)
    kickRef.current()
    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf)
      clearTimeout(quiet)
      editor.off('transaction', kick)
      window.removeEventListener('resize', kick)
      window.removeEventListener('scroll', kick, true)
    }
  }, [editor, host])

  const cursorKey = JSON.stringify(peer.cursor)
  useEffect(() => kickRef.current(), [cursorKey, peer.typing])

  const { user } = peer
  return (
    <div ref={ref} className={s.caret} style={{ '--peer': user.color } as React.CSSProperties} aria-hidden>
      <div ref={label} className={s.label} data-agent={user.kind === 'agent' || undefined}>
        {user.name}
        {peer.typing && <span className={s.typing} />}
      </div>
    </div>
  )
}
