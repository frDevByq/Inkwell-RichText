/** Inkwell Markdown 语法说明（给 Agent 的系统提示），自定义元素手册另见 elementManual */
export function markdownGuide(): string {
  return `# Inkwell Markdown

CommonMark + GFM，外加以下扩展。读到什么语法就按同样的语法写回，不要改写成 HTML。

- 块 ID：\`<!-- @b_xxxxxxxx -->\` 独占一行，标注紧随其后的块；列表项的 ID 写在项的首行末尾：\`- 文本 <!-- @b_x -->\`。按 ID 定位块，不要自己编造 ID
- 高亮 \`==文字==\`，下划线 \`:u[文字]\`，下标 \`:sub[2]\`，上标 \`:sup[2]\`
- 公式：行内 \`$E=mc^2$\`，块级 \`$$\` 独占一行包住 LaTeX
- 代码块：\`\`\`\`ts title="index.ts"\`\`\`\`；\`\`\`\`mermaid\`\`\`\` 代码块即 Mermaid 图表
- 图片：\`![替代文本](地址 "说明文字")\`；需要指定宽度时用 \`::image{src="…" width=320}\`
- 任务列表：\`- [ ] 待办\` / \`- [x] 已完成\`
- 表格：简单表格用 GFM；含合并单元格或多段落时用 \`:::table\` 包 \`::::tr\` / \`:::td{colspan=2}\`（外层冒号多于内层）
- 自定义元素用 directive：行内 \`:name[内容]{k=v}\`，叶子块 \`::name{k=v}\`，容器块 \`:::name{k=v}\` … \`:::\`
- 空段落写作 \`&nbsp;\``
}
