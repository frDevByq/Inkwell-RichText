import {
  type AgentPeer,
  broadcastChannelTransport,
  createInkwellDoc,
  indexedDBPersistence,
  type ColorScheme,
  type ContextMenuContext,
  type InkCodeBlockOptions,
  type InkContextMenuItem,
  Inkwell,
  type InkwellHandle,
  type MotionPreset,
  Pressable,
  type ThemeName,
} from '@inkwell/react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { annotate, bumpProgress, continueWriting, polish, replyToMention, summarize } from './agentDemo'
import { useFolder } from './folder'
import { ProgressBlock } from './ProgressBlock'
import { seed } from './seed'

/**
 * M4：文档存在 Y.Doc 里。IndexedDB 持久化（刷新不丢），BroadcastChannel 同步同源的其他标签页。
 * 每个标签页一个身份（sessionStorage），多开几个标签页就能看到彼此的光标。
 */
const persistence = indexedDBPersistence({ name: 'inkwell-playground' })
const doc = createInkwellDoc({
  id: 'playground',
  persistence,
  transports: [broadcastChannelTransport()],
  autoVersion: { interval: 2 * 60_000 },
})

const NAMES = ['青竹', '远山', '松烟', '砚田', '听雨', '晚晴', '寒江']
const me = (() => {
  const saved = sessionStorage.getItem('inkwell-user')
  if (saved) return JSON.parse(saved) as { id: string; name: string }
  const u = { id: `u_${Math.random().toString(36).slice(2, 8)}`, name: NAMES[Math.floor(Math.random() * NAMES.length)]! }
  sessionStorage.setItem('inkwell-user', JSON.stringify(u))
  return u
})()

type Panel = 'off' | 'md' | 'ids' | 'versions' | 'agent'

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
const extensions = [ProgressBlock]

/** 上传示例：宿主自行实现（这里模拟 1s 延迟后返回本地预览地址）；不传 uploadFile 时图片内联为 data URL */
const uploadFile = (file: File) => new Promise<string>((r) => setTimeout(() => r(URL.createObjectURL(file)), 1000))

const codeBlock: InkCodeBlockOptions = {
  onRun: ({ code, language, title }) => {
    console.info('[playground] run', { title, language, code })
    return new Promise((r) => setTimeout(r, 800))
  },
}

export function App() {
  const [scheme, setScheme] = useState<ColorScheme>('light')
  const [themeName, setThemeName] = useState<ThemeName>('clear')
  const theme = useMemo(() => ({ base: themeName }), [themeName])
  const [preset, setPreset] = useState<MotionPreset>('gentle')
  const [timeScale, setTimeScale] = useState(1.15)
  const [mode, setMode] = useState<'edit' | 'read'>('edit')
  const [panel, setPanel] = useState<Panel>('agent')
  const source = panel === 'md' || panel === 'ids' ? panel : 'off'
  const [authorView, setAuthorView] = useState(false)
  const [markdown, setMarkdownText] = useState('')
  const ref = useRef<InkwellHandle>(null)
  const [log, setLog] = useState<string[]>([])
  const push = useCallback((line: string) => setLog((l) => [line, ...l].slice(0, 30)), [])

  // Agent 常驻（不随面板开关）：被 @ 时自动回复
  const [agent, setAgent] = useState<AgentPeer | null>(null)
  // 放在顶层：切换面板时连接不断开
  const folder = useFolder(doc)
  useEffect(() => {
    const a = ref.current?.agents.join({ id: 'agent_moxiao', name: '墨小助', color: '#7A5AF8' }) ?? null
    setAgent(a)
    const off = a?.onMention((e) => void replyToMention(a, e, push).catch((err) => push(`出错：${(err as Error).message}`)))
    return () => {
      off?.()
      a?.leave()
    }
  }, [push])

  useEffect(() => {
    const w = window as unknown as Record<string, unknown>
    w.__inkwell = ref.current?.editor
    w.__inkwellManual = ref.current?.manual
    w.__inkwellBlocks = ref.current?.blocks
    w.__inkwellMarkdown = ref.current?.getMarkdown
    w.__inkwellDoc = doc
    w.__inkwellAgents = ref.current?.agents
  }, [])

  // 源码面板：编辑时按帧刷新
  const frame = useRef(0)
  const refresh = useCallback(() => {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      if (source !== 'off') setMarkdownText(ref.current?.getMarkdown({ ids: source === 'ids' }) ?? '')
    })
  }, [source])
  useEffect(refresh, [refresh])

  return (
    <Inkwell.Root
      ref={ref}
      className="app"
      doc={doc}
      user={me}
      authorView={authorView}
      defaultValue={seed}
      onUpdate={refresh}
      colorScheme={scheme}
      theme={theme}
      motion={{ preset, timeScale }}
      autofocus="end"
      contextMenu={contextMenu}
      codeBlock={codeBlock}
      extensions={extensions}
      uploadFile={uploadFile}
      editable={mode === 'edit'}
    >
      <header className="bar">
        <div className="mark">
          <span className="mark-cn">墨池</span>
          <span className="mark-en">Inkwell · playground</span>
        </div>
        <div className="controls">
          <Inkwell.Presence />
          <Segmented
            label="作者视图"
            value={authorView ? 'on' : 'off'}
            onChange={(v) => setAuthorView(v === 'on')}
            options={[
              { value: 'off', label: '正文' },
              { value: 'on', label: '作者' },
            ]}
          />
          <Segmented
            label="主题"
            value={themeName}
            onChange={setThemeName}
            options={[
              { value: 'clear', label: 'clear' },
              { value: 'paper', label: 'paper' },
            ]}
          />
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
          <Segmented
            label="面板"
            value={panel}
            onChange={setPanel}
            options={[
              { value: 'off', label: '关' },
              { value: 'agent', label: 'Agent' },
              { value: 'versions', label: '版本' },
              { value: 'md', label: 'MD' },
              { value: 'ids', label: 'ID' },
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
      <main className="page" data-source={panel !== 'off' || undefined}>
        <aside className="side">
          <Inkwell.Outline />
        </aside>
        <div className="doc">
          <Inkwell.Content />
          <Inkwell.KeyboardBar />
          <Inkwell.CommentRail className="rail" />
        </div>
        <AnimatePresence mode="wait">
          {panel !== 'off' && (
            <motion.aside
              key={source !== 'off' ? 'source' : panel}
              className="source"
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ type: 'spring', stiffness: 260, damping: 30 }}
            >
              {source !== 'off' && <pre>{markdown}</pre>}
              {panel === 'versions' && <Inkwell.Versions />}
              {panel === 'agent' && <AgentPanel agent={agent} log={log} push={push} folder={folder} />}
            </motion.aside>
          )}
        </AnimatePresence>
      </main>
    </Inkwell.Root>
  )
}

/** 模拟 Agent：宿主负责「脑」（这里是写死的脚本），组件库提供「手」（agents.join → AgentPeer） */
function AgentPanel({
  agent,
  log,
  push,
  folder,
}: {
  agent: AgentPeer | null
  log: string[]
  push: (line: string) => void
  folder: ReturnType<typeof useFolder>
}) {
  const [busy, setBusy] = useState(false)

  const run = (fn: (a: AgentPeer, log: (s: string) => void) => Promise<void>) => async () => {
    if (!agent || busy) return
    setBusy(true)
    try {
      await fn(agent, push)
    } catch (e) {
      push(`出错：${(e as Error).message}`)
    } finally {
      agent.setCursor(null)
      setBusy(false)
    }
  }

  return (
    <div className="agent">
      <p className="agent-intro">
        「墨小助」是一个进程内 Agent：独立的 Yjs 对等端。下面的按钮用脚本模拟 LLM 的输出，调用的是真实的 <code>agent.stream / apply / setCursor</code>。
      </p>
      <div className="agent-actions">
        <Pressable className="agent-btn" disabled={busy} onClick={run(continueWriting)}>流式续写</Pressable>
        <Pressable className="agent-btn" disabled={busy} onClick={run(polish)}>润色三处</Pressable>
        <Pressable className="agent-btn" disabled={busy} onClick={run(summarize)}>插入摘要</Pressable>
        <Pressable className="agent-btn" disabled={busy} onClick={run(bumpProgress)}>推进进度条</Pressable>
        <Pressable className="agent-btn" disabled={busy} onClick={run(annotate)}>批注两处</Pressable>
      </div>
      <p className="agent-intro">
        选中文字后右键「添加评论」（或 <code>⌘⌥M</code>），在评论里 <code>@墨小助</code>，它会通过 <code>onMention</code> 流式回复。
      </p>
      <FolderSection folder={folder} />
      <Pressable
        className="agent-btn agent-reset"
        onClick={async () => {
          await persistence.clear?.('playground')
          location.reload()
        }}
      >
        清空本地数据并重载
      </Pressable>
      <ol className="agent-log">
        <AnimatePresence initial={false}>
          {log.map((l, i) => (
            <motion.li key={log.length - i} layout initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}>
              {l}
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
    </div>
  )
}

/** 外部 Agent（Claude Code）：文档接到本机文件夹，命令行 inkwell checkout / sync 读写 .md 工作副本 */
function FolderSection({ folder }: { folder: ReturnType<typeof useFolder> }) {
  const { state, connect, disconnect, docId } = folder
  if (state.kind === 'unsupported') {
    return <p className="agent-intro">外部 Agent：需要支持 File System Access 的浏览器（Chrome / Edge）把文档接到本机文件夹。</p>
  }
  return (
    <div className="folder">
      <p className="agent-intro">
        外部 Agent（如 Claude Code）：把文档接到本机文件夹，再用命令行检出 <code>.md</code>，改完 <code>sync</code>，修改会带动画出现在这里。
      </p>
      <div className="agent-actions">
        {state.kind === 'on' ? (
          <>
            <span className="folder-name" title="文档同步到这个文件夹的 .inkwell/docs/">
              已连接 {state.name}/
            </span>
            <Pressable className="agent-btn agent-reset" onClick={() => void disconnect()}>
              断开
            </Pressable>
          </>
        ) : (
          <Pressable className="agent-btn" onClick={() => void connect()}>
            {state.kind === 'prompt' ? `重新连接 ${state.name}/` : '连接文件夹'}
          </Pressable>
        )}
      </div>
      <AnimatePresence initial={false}>
        {state.kind === 'on' && (
          <motion.pre
            className="folder-cmd"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
          >
            {`# 在 ${state.name}/ 里（选 apps/playground 时会读取其中的 inkwell.config.ts）
pnpm --filter @inkwell/cli build
alias inkwell="node <仓库>/packages/cli/dist/cli.js"
inkwell checkout ${docId} notes/playground.md --as "Claude Code"
# 改完 notes/playground.md 后
inkwell sync notes/playground.md
inkwell manual   # 给 Agent 的语法与工作流说明`}
          </motion.pre>
        )}
      </AnimatePresence>
    </div>
  )
}
