export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface SelectionMenuGate {
  /** selectionMenu 未被 false 关闭 */
  enabled: boolean
  /** 编辑器持有焦点 */
  focused: boolean
  /** 文字选区且非空（NodeSelection、光标不算） */
  textSelection: boolean
  /** 选区落在代码块内 */
  inCode: boolean
  /** 正在输入法组字 */
  composing: boolean
  /** 右键菜单打开中 */
  contextMenuOpen: boolean
  /**
   * 是否稳定：桌面为「没有在拖拽」（松开鼠标后才出现）；
   * 触屏为「选区已稳定约 300ms」（拖动手柄时不出现，避开系统选区工具栏的抖动）。
   */
  settled: boolean
  /** 过滤后至少有一项可见（只读时格式项被隐藏，评论仍可能保留） */
  hasItems: boolean
}

/** 选区浮动菜单是否应该显示 */
export function shouldShowSelectionMenu(g: SelectionMenuGate): boolean {
  return (
    g.enabled &&
    g.focused &&
    g.textSelection &&
    !g.inCode &&
    !g.composing &&
    !g.contextMenuOpen &&
    g.settled &&
    g.hasItems
  )
}

/** 选区两端坐标的包围盒（多行选区取起止点的并集） */
export function boundsOf(a: Box, b: Box): Box {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  }
}
