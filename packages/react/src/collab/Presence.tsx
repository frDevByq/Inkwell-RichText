import type { Peer } from '@inkwell/collab'
import { AnimatePresence, motion } from 'motion/react'
import type { CSSProperties } from 'react'
import { useInkwell } from '../context'
import { usePeers } from './hooks'
import s from './Collab.module.css'

export interface PresenceProps {
  /** 是否包含自己，默认 true */
  self?: boolean
  /** 最多显示几个，其余折叠为 +N */
  max?: number
  className?: string
  style?: CSSProperties
}

/** 在线成员头像：真人与 Agent（带 AI 标记，写入时呼吸） */
export function Presence({ self = true, max = 5, className, style }: PresenceProps) {
  const { motion: m } = useInkwell()
  // 同一用户多个标签页只显示一次
  const seen = new Set<string>()
  const peers = usePeers()
    .filter((p) => self || !p.self)
    .sort((a, b) => Number(b.self) - Number(a.self))
    .filter((p) => (seen.has(p.user.id) ? false : (seen.add(p.user.id), true)))
  const shown = peers.slice(0, max)
  const more = peers.length - shown.length
  const spring = m.enabled ? { type: 'spring' as const, ...m.spring } : { duration: 0 }

  return (
    <div className={[s.presence, className].filter(Boolean).join(' ')} style={style}>
      <AnimatePresence initial={false} mode="popLayout">
        {shown.map((p) => (
          <motion.div
            key={p.user.id}
            layout
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.6 }}
            transition={spring}
          >
            <Avatar peer={p} />
          </motion.div>
        ))}
        {more > 0 && (
          <motion.div key="+more" layout className={s.avatar} data-more="" transition={spring}>
            +{more}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function Avatar({ peer }: { peer: Peer }) {
  const { user } = peer
  const title = `${user.name}${peer.self ? '（我）' : ''}${user.kind === 'agent' ? ' · Agent' : ''}${peer.typing ? ' · 正在写入' : ''}`
  return (
    <div
      className={s.avatar}
      style={{ '--peer': user.color } as CSSProperties}
      title={title}
      data-agent={user.kind === 'agent' || undefined}
      data-typing={peer.typing || undefined}
    >
      {user.avatar ? <img src={user.avatar} alt="" /> : Array.from(user.name)[0]}
      {user.kind === 'agent' && <span className={s.badge}>AI</span>}
    </div>
  )
}
