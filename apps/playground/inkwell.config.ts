// 命令行（@inkwell/cli）读取的配置：声明 playground 的自定义元素，让 CLI 的 schema 与编辑器一致。
// Node ≥ 22.18 能直接加载 .ts（只做类型擦除），所以这里和被导入的文件都只能用类型导入、写明扩展名。
import { progressSpec } from './src/progress.spec.ts'

export default { blocks: [progressSpec] }
