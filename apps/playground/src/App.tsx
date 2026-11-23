import {
  type ColorScheme,
  type ContextMenuContext,
  type InkCodeBlockOptions,
  type InkContextMenuItem,
  Inkwell,
  type InkwellHandle,
  type MotionPreset,
  Pressable,
} from '@inkwell/react'
import { LayoutGroup, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { seed } from './seed'

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <LayoutGroup id={label}>
      <div className="seg" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <Pressable
            key={o.value}
            role="radio"
            aria-checked={value === o.value}
            className="seg-item"
            onClick={() => onChange(o.value)}
          >
            {value === o.value && (
              <motion.span layoutId="thumb" className="seg-thumb" transition={{ type: 'spring', stiffness: 380, damping: 32 }} />
            )}
            <span className="seg-label">{o.label}</span>
          </Pressable>
        ))}
      </div>
    </LayoutGroup>
  )
}

/** 右键菜单扩展示例：在默认项后追加「插入」分组 */
const contextMenu = (defaults: InkContextMenuItem[], ctx: ContextMenuContext): InkContextMenuItem[] => [
  ...defaults,
  {
    id: 'insert',
    title: '插入',
    icon: '+',
    group: 'custom',
    hidden: () => !ctx.editor.isEditable,
    children: [
      {
        id: 'date',
        title: '今天的日期',
        icon: '◷',
        run: ({ editor }) => {
          editor.chain().focus().insertContent(new Date().toLocaleDateString('zh-CN')).run()
        },
      },
      {
        id: 'hr',
        title: '分割线',
        icon: '—',
        run: ({ editor }) => {
          editor.chain().focus().setHorizontalRule().run()
        },
      },
    ],
  },
]

/** 代码块「运行」示例：宿主自行实现，这里只打印并模拟 0.8s 耗时 */
const codeBlock: InkCodeBlockOptions = {
  onRun: ({ code, language, title }) => {
    console.info('[playground] run', { title, language, code })
    return new Promise((r) => setTimeout(r, 800))
  },
}

export function App() {
  const [scheme, setScheme] = useState<ColorScheme>('light')
  const [preset, setPreset] = useState<MotionPreset>('gentle')
  const [timeScale, setTimeScale] = useState(1.15)
  const [mode, setMode] = useState<'edit' | 'read'>('edit')
  const ref = useRef<InkwellHandle>(null)

  useEffect(() => {
    ;(window as unknown as { __inkwell?: unknown }).__inkwell = ref.current?.editor
  }, [])

  return (
    <Inkwell.Root
      ref={ref}
      className="app"
      defaultContent={seed}
      colorScheme={scheme}
      motion={{ preset, timeScale }}
      autofocus="end"
      contextMenu={contextMenu}
      codeBlock={codeBlock}
      editable={mode === 'edit'}
    >
      <header className="bar">
        <div className="mark">
          <span className="mark-cn">墨池</span>
          <span className="mark-en">Inkwell · playground</span>
        </div>
        <div className="controls">
          <Segmented
            label="配色"
            value={scheme}
            onChange={setScheme}
            options={[
              { value: 'light', label: '亮' },
              { value: 'dark', label: '暗' },
              { value: 'system', label: '系统' },
            ]}
          />
          <Segmented
            label="模式"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'edit', label: '编辑' },
              { value: 'read', label: '只读' },
            ]}
          />
          <Segmented
            label="动效"
            value={preset}
            onChange={setPreset}
            options={[
              { value: 'gentle', label: 'gentle' },
              { value: 'soft', label: 'soft' },
              { value: 'snappy', label: 'snappy' },
              { value: 'none', label: 'none' },
            ]}
          />
          <label className="scale">
            <span>timeScale</span>
            <input
              type="range"
              min={0.5}
              max={3}
              step={0.05}
              value={timeScale}
              onChange={(e) => setTimeScale(+e.target.value)}
            />
            <output>{timeScale.toFixed(2)}×</output>
          </label>
        </div>
      </header>
      <main className="page">
        <Inkwell.Content />
      </main>
    </Inkwell.Root>
  )
}
