/** 输入模式：auto 按 `(pointer: coarse)` 判断；touch / pointer 强制指定 */
export type InkInputMode = 'auto' | 'touch' | 'pointer'

/** 解析输入模式为 touch 布尔值；coarse 为 `(pointer: coarse)` 的结果 */
export function resolveInput(input: InkInputMode = 'auto', coarse: boolean): boolean {
  if (input === 'touch') return true
  if (input === 'pointer') return false
  return coarse
}

/**
 * 软键盘遮挡的高度（px）：布局视口底部与 visualViewport 可见区域底部之差。
 * 没有 visualViewport 时传 null，返回 0。
 */
export function occludedHeight(layoutHeight: number, vv: { height: number; offsetTop: number } | null): number {
  if (!vv) return 0
  return Math.max(0, layoutHeight - (vv.height + vv.offsetTop))
}
