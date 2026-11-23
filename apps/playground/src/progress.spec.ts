import type { BlockSpec } from '@inkwell/core'

/**
 * 进度条的框架无关部分：ProgressBlock（React）在此基础上加渲染与图标，
 * inkwell.config.ts 直接导出它，命令行就能解析和写回 `::progress{…}`。
 * 只用类型导入，Node 可以直接加载这个文件。
 */
export const progressSpec = {
  name: 'progress',
  content: 'none',
  attrs: {
    value: { type: 'number', default: 0, min: 0, max: 100, description: '完成度百分比' },
    label: { type: 'string', default: '' },
  },
  markdown: { directive: 'progress' },
  inputRule: { find: /^\[(\d{1,3})%\]\s$/, attrs: (m: RegExpMatchArray) => ({ value: Number(m[1]) }) },
  feishu: {
    toBlocks: (n: { attrs: Record<string, unknown> }) => [
      { block_type: 2, text: { elements: [{ text_run: { content: `${n.attrs.label} ${n.attrs.value}%` } }] } },
    ],
  },
  agent: { description: '进度条，value 取 0-100，用于标记任务完成度' },
} as const satisfies BlockSpec
