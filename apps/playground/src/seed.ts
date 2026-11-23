/** playground 初始内容：Inkwell Markdown（M3 起用 defaultValue 直接载入） */
export const seed = `# 墨池

临池学书，池水尽墨。这是 **Inkwell** 的演练场：一个以手感为先的富文本编辑器。

## 试试这些

- 输入 \`/\`（中文输入法下的 \`、\` 也行）唤起斜杠菜单，支持拼音检索，比如 \`bt\`、\`daima\`
- 行首输入 \`## \`、\`- \`、\`1. \`、\`> \`、\`[] \`、\` \`\`\` \` 转换块
- 行内 \`**加粗**\`、\`==高亮==\`、\`\` \`代码\` \`\`、\`~~删除~~\`
- 用拼音输入法打几个字，看拼音如何变成汉字

> 所有变化都有弹簧动画：块的形变、位移、插入与删除，光标的移动，以及每一个新出现的字。

## M2 · 元素与扩展

:::callout{tone=tip}
把鼠标移到块的左侧：**+** 插入并唤起斜杠菜单，**⋮⋮** 拖动排序或单击打开块菜单。也可以行首输入 \`::: \` 创建提示框。
:::

下面的进度条是 playground 里用 \`defineBlock\` 声明的自定义块，行首输入 \`[60%]\` 加空格也能插入：

::progress{value=60 label="M2 完成度"}

行内公式：输入 \`$E=mc^2$\` 自动转换，比如 $e^{i\\pi}+1=0$。块级公式用 \`$$\` 加空格：

$$
\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}
$$

| 元素 | 插入方式 | Markdown |
| - | - | - |
| 表格 | 斜杠「表格」，右键管理行列 | GFM 表格 |
| 图片 | 粘贴、拖入、斜杠「图片」 | \`![说明](url)\` |
| Mermaid | 斜杠「Mermaid 图表」 | mermaid 代码块 |

\`\`\`mermaid
flowchart LR
  A[声明 defineBlock] --> B[渲染]
  A --> C[斜杠指令]
  A --> D[Markdown directive]
  A --> E[Agent 手册]
\`\`\`

## M3 · Inkwell Markdown

这篇文档本身就是用 Markdown 载入的（\`<Inkwell.Root defaultValue={markdown}>\`）。点右上角「源码」查看实时序列化结果，打开「ID」可以看到 Agent 用来定位块的注释。

- [x] 解析与序列化：CommonMark + GFM + ==高亮==、:u[下划线]、H:sub[2]O、x:sup[2]
- [x] directive：自定义元素无损往返
- [ ] 在控制台试试 \`__inkwellBlocks.apply([{ op: 'insert', after: 'end', markdown: '## Agent 写的' }])\`

## M4 · 本地协作与 Agent

文档现在存在 Y.Doc 里：刷新不丢（IndexedDB），同时打开两个标签页可以看到彼此的光标。右上角「Agent」面板里的墨小助是一个进程内 Agent，它的修改有自己的光标、身份色和作者归属；⌘Z 只撤销你自己的修改。打开「作者视图」看每段文字是谁写的，「版本」可以比较差异、一键恢复。

\`\`\`bash title="start_jar.sh"
#!/bin/bash

# JAR 文件路径
JAR_FILE="/home/javaweb/app-1.0.4.jar"
JVM_OPTS="-Dfile.encoding=UTF-8 -Xms6G -Xmx6G -XX:+UseG1GC"

if [ ! -f "$JAR_FILE" ]; then
  echo "错误：JAR 文件 $JAR_FILE 不存在！"
  exit 1
fi

nohup java $JVM_OPTS -jar "$JAR_FILE" > /dev/null 2>&1 &
\`\`\`
`
