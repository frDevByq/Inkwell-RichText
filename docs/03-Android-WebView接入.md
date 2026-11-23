# Inkwell · 墨池 —— Android WebView 接入

> 状态：草案实现（2026-12-02）· 包 `@inkwell/webview`、应用 `apps/webview-host`
> 依赖：[02-协同存储方案](02-协同存储方案.md)（`PersistenceAdapter`）、`@inkwell/react`

本文档说明：Android 原生 App 如何把墨池编辑器嵌进 WebView，原生与 Web 之间的消息协议，以及构建与拷贝步骤。Kotlin 代码仅为示例，本仓库不含 Android 工程。

## 1. 整体架构

```
┌──────────────────────── Android App ────────────────────────┐
│                                                             │
│  Activity / Fragment                                        │
│   ├─ 原生存储（文件 / Room）  ◄── storage.load/save/clear   │
│   ├─ 原生上传（OSS / 自建）   ◄── media.upload              │
│   ├─ 键盘 / 状态栏 insets     ──► setInsets                 │
│   │                                                         │
│  WebView ── WebViewAssetLoader ── assets/inkwell/index.html │
│   │  (https://appassets.androidplatform.net)                │
│   │                                                         │
│   └─ window.InkwellNative  ◄──────────────────────────┐     │
│        postMessage(json)  ──► 原生 handler            │     │
│        message 事件      ◄── replyProxy.postMessage   │     │
└──────────────────────────────────────────────────────┼─────┘
                                                       │ JSON 字符串（协议 v1）
┌──────────────────── Web（apps/webview-host）──────────┼─────┐
│                                                       ▼     │
│  createChannel(androidPort())                               │
│   ├─ nativePersistence(channel) ──► InkwellDoc (Yjs)        │
│   ├─ nativeUploadFile(channel)  ──► Inkwell.Root uploadFile │
│   └─ handle(setContent / exec / ...)  ──► InkwellHandle     │
│                                                             │
│  <Inkwell.Root doc ...><Inkwell.Content/></Inkwell.Root>    │
└─────────────────────────────────────────────────────────────┘
```

要点：

- 文档内容存在 Yjs 文档里，原生只负责**字节**：`storage.save` 追加 update，`storage.load` 返回日志，Web 侧用 `Y.mergeUpdates` 合并。原生端不需要 Yjs。
- 所有 Web 侧能力都通过 `window.InkwellNative` 这一个桥对象走协议，不另开接口。
- 浏览器开发时没有桥，`apps/webview-host` 自动改用内存端口，并在 `window.__inkwellNative` 挂一个模拟 native（见 §5）。

## 2. 消息协议（v1）

每条消息是一个 JSON 字符串，都带 `v: 1`。

| kind | 结构 | 说明 |
|---|---|---|
| `req` | `{ v, kind: 'req', id, method, params? }` | 一方请求另一方执行 `method`，`id` 由发起方生成 |
| `res` | `{ v, kind: 'res', id, result?, error?: { message, code? } }` | 对 `req` 的应答，`result` 与 `error` 二选一 |
| `evt` | `{ v, kind: 'evt', name, data? }` | 单向事件，无应答 |

错误 `code`：`not_found`（未注册的方法）、`handler_error`（处理函数抛错）。请求默认 15 秒超时。非法消息直接忽略，不抛错。

### 2.1 Native → Web 请求（req）

| method | params | result | 说明 |
|---|---|---|---|
| `setContent` | `{ markdown: string }` | `null` | 用 Inkwell Markdown 替换整篇文档（进撤销历史） |
| `getMarkdown` | — | `string` | 当前文档的 Inkwell Markdown （序列化结果以换行结尾，与输入比较时先 trimEnd） |
| `exec` | `{ command: string }` | `boolean` | 执行格式命令，见下表；未知命令报错 |
| `setTheme` | `{ base?: 'clear' \| 'paper', colorScheme?: 'light' \| 'dark' }` | `null` | 切换主题与配色，只传需要改的字段 |
| `setReadOnly` | `{ readOnly: boolean }` | `null` | 只读时关闭编辑 |
| `setInsets` | `{ top?: number, bottom?: number }` | `null` | 单位 CSS px。写入根元素 `--ink-safe-top`（顶部让出状态栏）与 `--ink-keyboard-inset`（底部让出键盘） |
| `focus` | — | `true` | 聚焦编辑器。WebView 里程序化聚焦不会弹出软键盘，native 端随后需调用 `InputMethodManager.showSoftInput(webView, 0)` |
| `blur` | — | `true` | 取消焦点（收起键盘） |
| `flush` | — | `true` | 等待文档载入完成，并让出一个微任务，保证此前的 `storage.save` 已投递。Web 端没有"等持久化写完"的 API，见 §6 |

`exec` 支持的 `command`：

| 分组 | 取值 |
|---|---|
| 行内格式 | `bold` `italic` `underline` `strike` `code` |
| 标题 | `heading1` `heading2` `heading3` |
| 列表 | `bulletList` `orderedList` `taskList` |
| 历史 | `undo` `redo`（协作模式下由 Yjs UndoManager 接管） |

### 2.2 Web → Native 事件（evt）

| name | data | 触发时机 |
|---|---|---|
| `ready` | — | 文档载入完成，编辑器可接收请求。**原生应等到收到 `ready` 再发请求**，否则可能收到 `not_found` |
| `change` | `{ markdown: string }` | 任何文档变更后防抖 300ms 发出，包括 `setContent` 与远端修改。原生不要把 `change` 原样回灌给 `setContent`，否则会循环 |
| `openLink` | `{ href: string }` | 点击正文中的链接。Web 端已 `preventDefault`，由原生决定如何打开 |
| `error` | `{ message: string }` | 页面未捕获的错误或未处理的 Promise 拒绝 |

### 2.3 Web → Native 请求（req，由原生实现）

| method | params | result | 说明 |
|---|---|---|---|
| `storage.load` | `{ docId }` | `string` \| `string[]` \| `null` | 返回 base64 单条，或 base64 日志数组（Web 端会合并）；没有则 `null` |
| `storage.save` | `{ docId, update: string }` | `null` | `update` 为 base64 的 Yjs 增量。**请追加到该文档的日志，不要覆盖** |
| `storage.clear` | `{ docId }` | `null` | 删除该文档全部日志 |
| `media.upload` | `{ name, type, data: string }` | `{ url: string }` | `data` 为文件内容的 base64。返回可访问的 URL，编辑器用它显示图片 |

注：`storage.load` 返回数组是对 `PersistenceAdapter` 约定的补充。原生端没有 Yjs，无法合并多条 update，因此由 Web 端合并。

## 3. Kotlin 侧参考代码

以下代码仅作示例，未编译。依赖：`androidx.webkit:webkit`（提供 `WebViewCompat`、`WebViewAssetLoader`）。

### 3.1 加载本地资源

```kotlin
val assetLoader = WebViewAssetLoader.Builder()
    .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
    .build()

webView.settings.javaScriptEnabled = true
webView.webViewClient = object : WebViewClientCompat() {
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
        assetLoader.shouldInterceptRequest(request.url)
}
webView.loadUrl("https://appassets.androidplatform.net/assets/inkwell/index.html")
```

### 3.2 注册桥并分发请求

```kotlin
const val ORIGIN = "https://appassets.androidplatform.net"

if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
    WebViewCompat.addWebMessageListener(
        webView, "InkwellNative", setOf(ORIGIN),
    ) { _, message, _, _, replyProxy ->
        val raw = message.data ?: return@addWebMessageListener
        dispatch(raw, replyProxy)   // 解析 JSON，处理 req，回 res
    }
}

fun dispatch(raw: String, reply: JavaScriptReplyProxy) {
    val msg = JSONObject(raw)
    when (msg.getString("kind")) {
        "req" -> handleRequest(msg, reply)  // storage.* / media.upload
        "evt" -> handleEvent(msg)           // ready / change / openLink / error
        "res" -> completeRequest(msg)       // 原生主动发出的 req 的应答
    }
}

fun respond(reply: JavaScriptReplyProxy, id: String, result: Any?) {
    val res = JSONObject().put("v", 1).put("kind", "res").put("id", id)
        .put("result", result ?: JSONObject.NULL)
    reply.postMessage(res.toString())   // 必须在主线程调用
}
```

### 3.3 原生主动请求 Web

```kotlin
private var seq = 0
private val pending = mutableMapOf<String, CompletableDeferred<JSONObject>>()
private lateinit var replyProxy: JavaScriptReplyProxy   // 在 "ready" 事件里保存

suspend fun call(method: String, params: JSONObject = JSONObject()): JSONObject {
    val id = "n${++seq}"
    val deferred = CompletableDeferred<JSONObject>()
    pending[id] = deferred
    val req = JSONObject().put("v", 1).put("kind", "req").put("id", id)
        .put("method", method).put("params", params)
    replyProxy.postMessage(req.toString())
    return withTimeout(15_000) { deferred.await() }
}

// 示例：把 Markdown 写进编辑器
call("setContent", JSONObject().put("markdown", "# 标题\n\n正文"))
```

同一个 `replyProxy` 用于原生 → Web 的全部消息，所以"回复"和"主动请求"都走它。

### 3.4 键盘与状态栏 insets

```kotlin
ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
    val density = resources.displayMetrics.density
    val top = insets.getInsets(WindowInsetsCompat.Type.statusBars()).top / density
    val bottom = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom / density
    call("setInsets", JSONObject().put("top", top).put("bottom", bottom))
    insets
}
```

页面已设置 `interactive-widget=resizes-content`，键盘弹出时布局视口已收缩。若发现光标仍被键盘遮住，再开启 `bottom`；否则 `bottom` 可以不传。

### 3.5 保存与调试

```kotlin
override fun onPause() {
    super.onPause()
    lifecycleScope.launch { call("flush") }   // 等待 storage.save 投递
}

// Debug 包才允许 Chrome DevTools 调试
if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
```

## 4. 构建与拷贝

```bash
export PATH=~/.nvm/versions/node/v22.23.4/bin:$PATH
cd /Users/byq/项目/个人工程/前端工程/Inkwell
pnpm install
pnpm --filter webview-host build          # 产物在 apps/webview-host/dist/
```

把 `dist/` 的全部内容拷到 Android 工程：

```
app/src/main/assets/inkwell/
├── index.html
└── assets/
    ├── index-*.js
    └── index-*.css
```

`vite.config.ts` 已设置 `base: './'`，资源路径是相对的，因此放在 `assets/inkwell/` 下即可由 §3.1 加载。

浏览器调试：`pnpm --filter webview-host dev`（端口 5274，`.claude/launch.json` 中的 `webview-host`）。没有 Android 桥时页面会使用内存端口和模拟 native，控制台可用：

```js
const n = window.__inkwellNative
await n.request('setContent', { markdown: '# 你好' })
await n.request('exec', { command: 'bold' })
n.events   // 查看 Web 发出的 ready / change / ... 事件
```

文档 ID 从 URL 的 `?doc=` 读取，默认 `default`；作者身份从 `?user=`（稳定 ID）与 `?name=`（显示名）读取，不传时每次加载生成临时身份，作者归属会分裂，正式接入务必传入。

## 5. 包与应用结构

| 路径 | 内容 |
|---|---|
| `packages/webview/src/protocol.ts` | 消息类型、`parseMessage`、base64 编解码 |
| `packages/webview/src/channel.ts` | `createChannel`：请求 / 应答 / 事件 / 超时 / 销毁 |
| `packages/webview/src/ports.ts` | `androidPort`（读取 `window.InkwellNative`）、`createMockPortPair`（内存双端口） |
| `packages/webview/src/adapters.ts` | `nativePersistence`（实现 `PersistenceAdapter`）、`nativeUploadFile` |
| `apps/webview-host/src/main.tsx` | 选择端口、创建文档、挂载应用 |
| `apps/webview-host/src/App.tsx` | native 请求处理、事件发送、链接拦截、防抖 `change` |
| `apps/webview-host/src/commands.ts` | `exec` 的命令映射 |
| `apps/webview-host/src/mockNative.ts` | 浏览器开发用的模拟 native（`window.__inkwellNative`） |

## 6. 已知限制

- **WebView 版本**：需要 Chrome 113 及以上（CSS Highlight API、`linear()` 缓动）。低版本需要降级或不接入。
- **协作传输未实现**：当前只做本地持久化（`storage.*`），没有 `transports`，多设备实时同步不可用。协作接入留到后续里程碑。
- **`flush` 不是真正的"写完"**：Web 端的 `InkwellDoc` 没有暴露等待持久化的接口。当前只保证此前的 `storage.save` 已经投递给原生，原生端的写盘仍是异步的。若需要强保证，应在 `InkwellDoc` 上补充 flush API。
- **日志不压缩**：`storage.save` 只追加，日志会随编辑持续增长。目前没有压缩接口，后续需要增加 `storage.compact` 或由 Web 端在载入后回写整篇状态。
- **大文档开销**：每次增量都经过 base64 与 JSON 桥接，编辑频繁时有开销；变更 `change` 有 300ms 防抖，但 `getMarkdown` 是全量序列化。
- **超时**：Web 端请求默认 15 秒超时，`media.upload` 上传大文件时可能不够，需要时再调整。
- **包体积**：`@inkwell/react` 依赖 Mermaid 等，`webview-host` 构建产物的主 chunk 约 2 MB（未拆分），首次加载会偏慢。
- **安全**：`addWebMessageListener` 只允许 `https://appassets.androidplatform.net` 源；`setContent`、`exec` 等由原生触发，`openLink` 的 `href` 应由原生校验 scheme 后再打开。
