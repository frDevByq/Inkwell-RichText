import { Callout } from './Callout'
import { ImageBlock } from './Image'
import { MathBlock, MathInline } from './Math'
import { Mermaid } from './Mermaid'

export { Callout, calloutTones, type CalloutTone } from './Callout'
export { ImageBlock, insertImageFiles, pickImages } from './Image'
export { MathBlock, MathInline, renderMath } from './Math'
export { Mermaid } from './Mermaid'

/** 默认启用的内置元素；用 Root 的 elements prop 增删 */
export const defaultElements = [Callout, MathBlock, MathInline, Mermaid, ImageBlock]
