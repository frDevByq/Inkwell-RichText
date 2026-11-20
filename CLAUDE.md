# Inkwell · 墨池

纯前端 React 富文本编辑器组件库。完整方案见 [docs/01-方案设计.md](docs/01-方案设计.md)，动手前先读对应章节。

## 硬约束

- **无后端**：不引入服务端、SQLite、任何网络请求。持久化、传输、上传、链接解析、飞书 API 一律设计为宿主注入的适配器。
- **定制走 props / 插槽 / 主题令牌**，不做设置面板。
- **所有变化都有弹簧动画**（含形变、布局变化），参数来自 `motion` prop；必须尊重 `reducedMotion`。
- 组件库不调用 LLM，只提供 Agent 的「手」。
- 样式：CSS 变量（`--ink-*`）+ CSS Modules，不引入 Tailwind。默认强调色 `#0B7FC2`。
- 默认主题：不用渐变、不用深阴影、不嵌套卡片，单一强调色。

## 工程

- pnpm monorepo：`packages/{core,markdown,feishu,react,bridge}`、`apps/playground`
- 编辑内核 Tiptap v3；打包 tsup；测试 vitest + playwright；React 为 peer dependency
- 常用命令（在根目录）：
  - `pnpm install`
  - `pnpm dev` — 启动 playground
  - `pnpm build` / `pnpm test` / `pnpm typecheck` / `pnpm lint`

## 协作约定

- 版本管理用 **JJ**（与 git 共存）。每完成一次修改提交一次：`jj describe -m "..."` 后 `jj new`。
- 提交信息用中文，格式 `type(scope): 描述`；**不加任何 AI 署名 / Co-Authored-By**。
- **推送前必须征得用户同意**。
- 每个里程碑结束：playground 截图自检 + Playwright 测试。
