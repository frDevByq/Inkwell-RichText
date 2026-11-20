export interface SpringConfig {
  stiffness: number
  damping: number
  mass: number
}

export interface SpringState {
  x: number
  v: number
}

/** 半隐式欧拉积分，子步长 ≤ 1/240s，dt 单位秒 */
export function stepSpring(s: SpringState, target: number, c: SpringConfig, dt: number): void {
  let t = Math.min(dt, 0.1)
  while (t > 0) {
    const h = Math.min(t, 1 / 240)
    const f = -c.stiffness * (s.x - target) - c.damping * s.v
    s.v += (f / c.mass) * h
    s.x += s.v * h
    t -= h
  }
}

export const isSettled = (s: SpringState, target: number, eps = 0.01) =>
  Math.abs(s.x - target) < eps && Math.abs(s.v) < eps * 10

/** 时间倍率 T：周期 ∝ √(m/k)，阻尼比保持不变 → k/T²、c/T */
export function scaleSpring(c: SpringConfig, timeScale: number): SpringConfig {
  const t = Math.max(timeScale, 0.01)
  return { stiffness: c.stiffness / (t * t), damping: c.damping / t, mass: c.mass }
}

/** 把弹簧曲线采样成 CSS `linear()` 缓动，供纯 CSS 动画使用 */
export function springEasing(c: SpringConfig, samples = 32): { easing: string; duration: number } {
  const dt = 1 / 240
  const s: SpringState = { x: 0, v: 0 }
  const xs: number[] = [0]
  let t = 0
  while (t < 3 && !(t > 0.05 && isSettled(s, 1, 0.001))) {
    stepSpring(s, 1, c, dt)
    t += dt
    xs.push(s.x)
  }
  xs[xs.length - 1] = 1
  const pts: string[] = []
  for (let i = 0; i <= samples; i++) {
    const v = xs[Math.round((i / samples) * (xs.length - 1))] ?? 1
    pts.push(String(Math.round(v * 1000) / 1000))
  }
  return { easing: `linear(${pts.join(', ')})`, duration: Math.round(t * 1000) }
}
