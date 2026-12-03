# Inkwell · 墨池

纯前端的 React 富文本编辑器组件库。适合用作个人知识库、文档库的编辑底座：块式编辑，人和 Agent 在本地协作，兼容 Markdown，所有变化都有弹簧动画。

> 中文名「墨池」：Inkwell 直译为「墨水池」，也取王羲之「临池学书，池水尽墨」的典故。

## 特点

- **无后端**：不带服务端，也不发网络请求。持久化、传输、上传、链接解析都由宿主以适配器形式注入。
- **组合式 API**：通过 props、插槽和主题令牌定制，不提供设置面板。布局由宿主决定。
- **全动效**：输入、光标、块的增删和移动、尺寸变化都走弹簧动画（FLIP 布局引擎）。参数来自 `motion` prop，并尊重 `reducedMotion`。
- **Inkwell Markdown**：在 CommonMark + GFM 基础上用 directive 语法扩展，自定义元素可以无损往返。它是 Agent 读写的主格式。
- **本地协作**：基于 Yjs，人、进程内 Agent、多个标签页都是同一个 `Y.Doc` 的对等端，支持作者视图、版本快照和评论批注。
- **自定义元素**：`defineBlock / defineInline / defineMark` 一处声明，渲染、斜杠指令、Markdown 和 Agent 说明都能用上。
- **多端**：PC 与触屏两种输入模式，并提供 Android WebView 接入层。

## 快速上手

```tsx
import { Inkwell, createInkwellDoc, indexedDBPersistence, broadcastChannelTransport } from '@inkwell/react'

const doc = createInkwellDoc({
  id: 'note-1',
  persistence: indexedDBPersistence(),
  transports: [broadcastChannelTransport()],
})

export function Editor() {
  return (
    <Inkwell.Root
      doc={doc}
      user={{ id: 'u_me', name: '我' }}
      theme={{ base: 'clear' }}
      motion={{ preset: 'gentle' }}
      defaultValue="# 你好，墨池"
    >
      <Inkwell.Outline />
      <Inkwell.Content />
      <Inkwell.CommentRail />
      <Inkwell.SelectionMenu />
    </Inkwell.Root>
  )
}
```

`Inkwell.Content` 是唯一必需的组件，其余都可以按需组合。主题有 `clear`（默认，白底，强调色 `#226CAC`）和 `paper`（暖白，强调色 `#0B7FC2`）两套，令牌可以逐项覆盖。

## 包结构

| 包 | 说明 |
| --- | --- |
| `@inkwell/core` | schema、内置元素 spec、扩展体系、FLIP 引擎，不依赖框架 |
| `@inkwell/markdown` | Inkwell Markdown 的解析与序列化、块操作 API |
| `@inkwell/collab` | Yjs：InkwellDoc、持久化 / 传输适配器、AgentPeer、作者、版本、评论 |
| `@inkwell/react` | React 组件、hooks、浮层、光标、动效、默认主题 |
| `@inkwell/cli` | 本机命令行：`.md` 工作副本的 checkout / sync，供 Claude Code 等 Agent 使用 |
| `@inkwell/webview` | Android WebView 接入的 Web 侧：消息协议、原生存储与上传适配器 |

应用：

- `apps/playground`：演示站，用于视觉和动效自检
- `apps/webview-host`：嵌入 Android WebView 的宿主页面

## 开发

需要 Node ≥ 22 和 pnpm 10。

```bash
pnpm install
```

```bash
pnpm dev        # 启动 playground（http://localhost:5273）
```

```bash
pnpm test       # vitest 单测
```

```bash
pnpm typecheck
```

```bash
pnpm build      # 构建 packages/*（tsup 打 JS，tsc 生成 .d.ts）
```

各包 `exports` 为条件导出：仓库内通过 `source` 条件直接使用 `src`，外部引用默认拿到 `dist` 构建产物（需先 `pnpm build`）。

## 命令行

```bash
pnpm --filter @inkwell/cli build
node packages/cli/dist/cli.js --help
```

常用命令：`init`、`ls`、`cat`、`checkout`、`sync`、`status`、`manual`。Agent 用 Read / Edit 改 `.md`，执行 `inkwell sync` 后，修改会按块对齐、字符级合并回协作文档，并保留作者归属。

## 进度

- [x] M1 骨架与手感（主题、组合 API、斜杠菜单、自定义光标、输入动画、FLIP）
- [x] M2 元素与扩展体系（块 ID、`defineBlock`、拖拽柄、代码块、表格、公式等）
- [x] M3 Inkwell Markdown（无损往返、块操作 API）
- [x] M4 本地协作与 Agent（Y.Doc、IndexedDB、多标签页、AgentPeer、版本）
- [x] M5 评论批注
- [x] M6a 文件同步与 CLI
- [x] 触屏模式、选区菜单、Android WebView 接入
- [ ] M6b bridge（MCP、远端 Yjs 同步）
- [ ] M7 飞书兼容

## 文档

- [方案设计](docs/01-方案设计.md)
- [协同存储方案](docs/02-协同存储方案.md)
- [Android WebView 接入](docs/03-Android-WebView接入.md)
