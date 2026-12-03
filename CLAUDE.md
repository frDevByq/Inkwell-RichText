# Inkwell · 墨池

纯前端 React 富文本编辑器组件库。完整方案见 [docs/01-方案设计.md](docs/01-方案设计.md)，动手前先读对应章节。

## 硬约束

- **无后端**：不引入服务端、SQLite、任何网络请求。持久化、传输、上传、链接解析、飞书 API 一律设计为宿主注入的适配器。
- **定制走 props / 插槽 / 主题令牌**，不做设置面板。
- **所有变化都有弹簧动画**（含形变、布局变化），参数来自 `motion` prop；必须尊重 `reducedMotion`。
- 组件库不调用 LLM，只提供 Agent 的「手」。
- 样式：CSS 变量（`--ink-*`）+ CSS Modules，不引入 Tailwind。默认主题 `clear`（白底、强调色 `#226CAC`），另有 `paper`（暖白、`#0B7FC2`），`theme.base` 切换。
- 默认主题：不用渐变、不用深阴影、不嵌套卡片，单一强调色。

## 工程

- Node ≥ 22（`.nvmrc`；本机默认 v20，执行前 `nvm use` 或把 `~/.nvm/versions/node/v22.*/bin` 放到 PATH 前面）
- pnpm monorepo：现有 `packages/{core,markdown,collab,react,cli}`、`apps/playground`；`feishu / bridge` 到对应里程碑再建。Yjs 相关全部在 `collab`
- `cli`（M6a，方案见 `docs/02-协同存储方案.md`）：Node 端命令行，tsup 打成单文件 `packages/cli/dist/cli.js`，改了 core / markdown / collab 后要重新 build 才生效；schema 用 core 的 `headlessExtensions()`，内置元素的 spec 改动要同时保持 core 与 react 一致
- 编辑内核 Tiptap v3；React 为 peer dependency；各包 `exports` 用条件导出：`source` 指向 `src`（仓库内 tsconfig `customConditions`、playground / webview-host / vitest 的 `resolve.conditions`、cli 的 tsup 都带上它），默认指向 `dist`，供外部项目以 `link:` 或 submodule 引用构建产物
- 构建：tsup 只打 JS，`.d.ts` 由 `tsc -p tsconfig.build.json` 生成（TS 7 没有 compiler API，tsup 的 dts 不可用）
- 常用命令（在根目录）：`pnpm dev`（playground，端口 5273）/ `pnpm build` / `pnpm test` / `pnpm typecheck`
- 验证：单测用 vitest。**除非用户明确要求，不做浏览器预览测试**（不自行启动 / 截图 / 点击 playground）；需要时用内置浏览器预览 `.claude/launch.json` 里的 `playground`，playground 把编辑器挂在 `window.__inkwell` 上，块 API 在 `window.__inkwellBlocks`，协作文档在 `window.__inkwellDoc`，`window.__inkwellAgents.join()` 可在控制台创建 Agent

## 实现要点

- **不要给 ProseMirror 管理的 DOM 写 style 或属性**：PM 的 MutationObserver 会把它当成外部修改，重绘节点，动画随之丢失。块级动画用原生 `el.animate()`（WAAPI），弹簧曲线用 `springEasing()` 采样成 `linear()`。
- 协作模式（Root 传 `doc`）下内置 undoRedo 关闭，由 Yjs UndoManager 接管；远端修改的事务带 `y-sync$` meta，以整块替换到达。编辑器挂载时不要往空文档写东西（会挡住初始内容），种子逻辑见 `InkwellDoc.seed`。
- motion 14 对 transform 的弹簧动画走 WAAPI，inline style 一直是 `none`；检查动画状态要看 `getComputedStyle` 或 `getAnimations()`。

## 协作约定

- 版本管理用 **JJ**（与 git 共存）。每完成一次修改提交一次：`jj describe -m "..."` 后 `jj new`。
- 提交信息用中文，格式 `type(scope): 描述`；**不加任何 AI 署名 / Co-Authored-By**。
- **推送前必须征得用户同意**。
- 每个里程碑结束：跑 `pnpm test` / `pnpm typecheck`；浏览器截图自检和交互验证仅在用户要求时进行（暂不引入 Playwright）。
