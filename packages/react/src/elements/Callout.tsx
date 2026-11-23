import { motion } from 'motion/react'
import { Dropdown, type DropdownItem } from '../code/Dropdown'
import { useInkwell } from '../context'
import { defineBlock, Editable } from '../define'
import s from './elements.module.css'
import { svgIcon } from './icon'

export const calloutTones = ['info', 'tip', 'warning', 'danger', 'note'] as const
export type CalloutTone = (typeof calloutTones)[number]

const toneLabel: Record<CalloutTone, string> = { info: '信息', tip: '提示', warning: '警告', danger: '危险', note: '备注' }
const toneIcon: Record<CalloutTone, string> = { info: 'ℹ️', tip: '💡', warning: '⚠️', danger: '⛔', note: '📝' }

/** 提示框：`:::callout{tone="warning" icon="⚠️"}`，内部可放任意块 */
export const Callout = defineBlock({
  name: 'callout',
  content: 'blocks',
  attrs: {
    tone: { type: 'string', options: calloutTones, default: 'info', description: '决定底色与默认图标' },
    icon: { type: 'string', default: '', description: 'emoji，留空用 tone 的默认图标' },
  },
  slash: {
    title: '提示框',
    icon: svgIcon(
      <>
        <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
        <path d="M8 10h8M8 14h5" />
      </>,
    ),
    keywords: ['callout', 'alert', 'tishi', 'tsk', 'note'],
    group: '块',
  },
  // ::: 或 :::warning 加空格
  inputRule: {
    find: /^:::([a-z]+)?\s$/,
    attrs: (m) => ({ tone: m[1] ?? 'info' }),
  },
  agent: { description: '提示框（Callout），tone 取 info / tip / warning / danger / note，内部是普通 Markdown 块' },
  render: function CalloutView({ attrs, updateAttrs, editable }) {
    const { motion: m } = useInkwell()
    const tone = attrs.tone as CalloutTone
    const icon = attrs.icon || toneIcon[tone]
    const items: DropdownItem[] = calloutTones.map((t) => ({
      id: t,
      label: `${toneIcon[t]}  ${toneLabel[t]}`,
      checked: t === tone,
    }))
    const face = (
      <motion.span
        key={icon}
        className={s.calloutIcon}
        initial={m.enabled ? { scale: 0.4, opacity: 0 } : false}
        animate={{ scale: 1, opacity: 1 }}
        transition={m.enabled ? { type: 'spring', ...m.spring } : { duration: 0 }}
      >
        {icon}
      </motion.span>
    )
    return (
      <div className={s.callout} data-tone={tone}>
        <div className={s.calloutSide} contentEditable={false}>
          {editable ? (
            <Dropdown
              label="提示框类型"
              items={items}
              placement="bottom-start"
              onSelect={(id) => updateAttrs({ tone: id as CalloutTone, icon: '' })}
              triggerClassName={s.calloutBtn}
              trigger={face}
            />
          ) : (
            face
          )}
        </div>
        <Editable className={s.calloutBody} />
      </div>
    )
  },
})
