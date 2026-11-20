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
<h3>待办</h3>
<ul data-type="taskList">
  <li data-type="taskItem" data-checked="true"><p>monorepo 与主题令牌</p></li>
  <li data-type="taskItem" data-checked="false"><p>块 ID 与 <mark>defineBlock</mark></p></li>
</ul>
<pre><code>const ink = new Inkwell({ motion: 'gentle' })</code></pre>
<p></p>
`
