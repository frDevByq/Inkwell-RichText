import type { BlockChange } from '@inkwell/collab'
import { AnimatePresence, motion } from 'motion/react'
import { type CSSProperties, useMemo, useState } from 'react'
import { useInkwell } from '../context'
import { Pressable } from '../Ripple'
import { timeAgo, useVersions } from './hooks'
import s from './Collab.module.css'

export interface VersionsProps {
  className?: string
  style?: CSSProperties
  /** 恢复后回调 */
  onRestore?: (id: string) => void
}

/** 版本时间线：手动保存、与当前内容的块级差异、一键恢复 */
export function Versions({ className, style, onRestore }: VersionsProps) {
  const { collab, motion: m } = useInkwell()
  const versions = useVersions()
  const [open, setOpen] = useState<string | null>(null)
  const spring = m.enabled ? { type: 'spring' as const, ...m.spring } : { duration: 0 }
  if (!collab) return null
  const { doc } = collab

  return (
    <div className={[s.versions, className].filter(Boolean).join(' ')} style={style}>
      <Pressable className={s.save} onClick={() => doc.versions.create({ label: `手动保存 ${new Date().toLocaleTimeString().slice(0, 5)}` })}>
        保存当前版本
      </Pressable>
      {!versions.length && <p className={s.empty}>还没有版本。编辑一段时间后会自动保存。</p>}
      <motion.ol className={s.timeline} layout transition={spring}>
        <AnimatePresence initial={false}>
          {versions.map((v) => {
            const by = doc.getUser(v.by)
            const active = open === v.id
            return (
              <motion.li
                key={v.id}
                layout="position"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={spring}
                className={s.version}
                data-active={active || undefined}
              >
                <button type="button" className={s.versionHead} onClick={() => setOpen(active ? null : v.id)}>
                  <span className={s.dot} style={{ '--peer': by?.color } as CSSProperties} />
                  <span className={s.versionTitle}>{v.label ?? '自动保存'}</span>
                  <span className={s.versionMeta}>
                    {by?.name ?? '未知'} · {timeAgo(v.at)}
                  </span>
                </button>
                <AnimatePresence initial={false}>
                  {active && (
                    <motion.div
                      key="diff"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={spring}
                      style={{ overflow: 'hidden' }}
                    >
                      <VersionDiff id={v.id} />
                      <Pressable
                        className={s.restore}
                        onClick={() => {
                          collab.restoreVersion(v.id)
                          setOpen(null)
                          onRestore?.(v.id)
                        }}
                      >
                        恢复到此版本
                      </Pressable>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.li>
            )
          })}
        </AnimatePresence>
      </motion.ol>
    </div>
  )
}

function VersionDiff({ id }: { id: string }) {
  const { collab } = useInkwell()
  // 打开时算一次：差异是「该版本 → 当前」
  const changes = useMemo<BlockChange[]>(() => collab?.diffVersion(id) ?? [], [collab, id])
  const shown = changes.filter((c) => c.type !== 'same')
  const same = changes.length - shown.length
  if (!shown.length) return <p className={s.empty}>与当前内容相同</p>
  return (
    <div className={s.diff}>
      {shown.map((c) => (
        <div key={`${c.type}:${c.id}`} className={s.change} data-type={c.type}>
          {c.type === 'changed' ? (
            <>
              <pre className={s.before}>{c.before}</pre>
              <pre className={s.after}>{c.after}</pre>
            </>
          ) : (
            <pre className={c.type === 'removed' ? s.before : s.after}>{c.type === 'removed' ? c.before : c.after}</pre>
          )}
        </div>
      ))}
      {same > 0 && <p className={s.empty}>另有 {same} 个块未改动</p>}
    </div>
  )
}
