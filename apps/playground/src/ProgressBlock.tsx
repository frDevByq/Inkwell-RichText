import { defineBlock, useInkwellMotion } from '@inkwell/react'
import { motion } from 'motion/react'

const ProgressIcon = (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
    <rect x="3" y="9" width="18" height="6" rx="3" />
    <path d="M6 12h7" strokeWidth="3" />
  </svg>
)

/**
 * M2 验收：用 defineBlock 声明一个进度条。
 * 一处声明同时得到渲染、斜杠指令（jindu / jd）、输入规则（行首输入 [60%] 加空格）、
 * directive（::progress{value=60 label="…"}）、飞书降级和 Agent 手册。
 */
export const ProgressBlock = defineBlock({
  name: 'progress',
  content: 'none',
  attrs: {
    value: { type: 'number', default: 0, min: 0, max: 100, description: '完成度百分比' },
    label: { type: 'string', default: '' },
  },
  markdown: { directive: 'progress' },
  slash: { title: '进度条', icon: ProgressIcon, keywords: ['jindu', 'jd', 'progress'], group: '组件', attrs: { value: 30 } },
  inputRule: { find: /^\[(\d{1,3})%\]\s$/, attrs: (m) => ({ value: Number(m[1]) }) },
  feishu: { toBlocks: (n) => [{ block_type: 2, text: { elements: [{ text_run: { content: `${n.attrs.label} ${n.attrs.value}%` } }] } }] },
  agent: { description: '进度条，value 取 0-100，用于标记任务完成度' },
  // render 按组件渲染，可以用 hooks；动画参数跟随 <Inkwell.Root motion>
  render: function ProgressView({ attrs, updateAttrs, editable }) {
    const m = useInkwellMotion()
    return (
    <div className="progress">
      {editable ? (
        <input
          className="progress-label"
          value={attrs.label}
          placeholder="进度"
          onChange={(e) => updateAttrs({ label: e.target.value })}
        />
      ) : (
        <span className="progress-label">{attrs.label || '进度'}</span>
      )}
      <div className="progress-track">
        <motion.div
          className="progress-fill"
          initial={false}
          animate={{ width: `${attrs.value}%` }}
          transition={m.enabled ? { type: 'spring', ...m.spring } : { duration: 0 }}
        />
        {editable && (
          <input
            className="progress-range"
            type="range"
            min={0}
            max={100}
            value={attrs.value}
            aria-label="完成度"
            onChange={(e) => updateAttrs({ value: Number(e.target.value) })}
          />
        )}
      </div>
      <span className="progress-value">{attrs.value}%</span>
    </div>
    )
  },
})
