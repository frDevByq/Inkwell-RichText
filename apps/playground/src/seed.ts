export const seed = `
<h1>墨池</h1>
<p>临池学书，池水尽墨。这是 <strong>Inkwell</strong> 的演练场：一个以手感为先的富文本编辑器。</p>
<h2>试试这些</h2>
<ul>
  <li><p>输入 <code>/</code>（中文输入法下的 <code>、</code> 也行）唤起斜杠菜单，支持拼音检索，比如 <code>bt</code>、<code>daima</code></p></li>
  <li><p>行首输入 <code>## </code>、<code>- </code>、<code>1. </code>、<code>&gt; </code>、<code>[] </code>、<code>\`\`\`</code> 转换块</p></li>
  <li><p>行内 <code>**加粗**</code>、<code>==高亮==</code>、<code>\`代码\`</code>、<code>~~删除~~</code></p></li>
  <li><p>用拼音输入法打几个字，看拼音如何变成汉字</p></li>
</ul>
<blockquote><p>所有变化都有弹簧动画：块的形变、位移、插入与删除，光标的移动，以及每一个新出现的字。</p></blockquote>
<h2>M2 · 元素与扩展</h2>
<div data-ink-block="callout" data-tone="tip"><p>把鼠标移到块的左侧：<strong>+</strong> 插入并唤起斜杠菜单，<strong>⋮⋮</strong> 拖动排序或单击打开块菜单。也可以行首输入 <code>::: </code> 创建提示框。</p></div>
<p>下面的进度条是 playground 里用 <code>defineBlock</code> 声明的自定义块，行首输入 <code>[60%]</code> 加空格也能插入：</p>
<div data-ink-block="progress" data-value="60" data-label="M2 完成度"></div>
<p>行内公式：输入 <code>$E=mc^2$</code> 自动转换，比如 <span data-ink-inline="mathInline" data-latex="e^{i\\pi}+1=0"></span>。块级公式用 <code>$$</code> 加空格：</p>
<div data-ink-block="mathBlock" data-latex="\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}"></div>
<table>
  <tr><th><p>元素</p></th><th><p>插入方式</p></th><th><p>Markdown</p></th></tr>
  <tr><td><p>表格</p></td><td><p>斜杠「表格」，右键管理行列</p></td><td><p>GFM 表格</p></td></tr>
  <tr><td><p>图片</p></td><td><p>粘贴、拖入、斜杠「图片」</p></td><td><p><code>![说明](url)</code></p></td></tr>
  <tr><td><p>Mermaid</p></td><td><p>斜杠「Mermaid 图表」</p></td><td><p><code>::mermaid{code="…"}</code></p></td></tr>
</table>
<div data-ink-block="mermaid" data-code="flowchart LR&#10;  A[声明 defineBlock] --&gt; B[渲染]&#10;  A --&gt; C[斜杠指令]&#10;  A --&gt; D[Markdown directive]&#10;  A --&gt; E[Agent 手册]"></div>
<h3>待办</h3>
<ul data-type="taskList">
  <li data-type="taskItem" data-checked="true"><p>monorepo 与主题令牌</p></li>
  <li data-type="taskItem" data-checked="false"><p>块 ID 与 <mark>defineBlock</mark></p></li>
</ul>
<pre data-title="start_jar.sh"><code class="language-bash">#!/bin/bash

# JAR 文件路径
JAR_FILE="/home/javaweb/app-1.0.4.jar"
APP_NAME="app"
JVM_OPTS="-Dfile.encoding=UTF-8 -Xms6G -Xmx6G -XX:MetaspaceSize=256M -XX:MaxMetaspaceSize=512M -XX:+UseG1GC"

# 检查 JAR 文件是否存在
if [ ! -f "\$JAR_FILE" ]; then
  echo "错误：JAR 文件 \$JAR_FILE 不存在！"
  exit 1
fi

nohup java \$JVM_OPTS -jar "\$JAR_FILE" &gt; /dev/null 2&gt;&amp;1 &amp;</code></pre>
<p></p>
`
