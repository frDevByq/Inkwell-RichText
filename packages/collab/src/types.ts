export type PeerKind = 'human' | 'agent'

/** 文档里的一个身份（真人或 Agent） */
export interface InkUser {
  id: string
  name: string
  /** 身份色：光标、作者视图、写入闪烁；不传按 id 生成 */
  color?: string
  avatar?: string
}

export interface ResolvedUser extends Required<Omit<InkUser, 'avatar'>> {
  avatar?: string
  kind: PeerKind
}

/** 一个 Yjs 客户端（一次编辑会话）对应的身份与时间 */
export interface ClientInfo {
  user: string
  /** 会话开始、最后一次写入（ms） */
  start: number
  last: number
}

/** 块级作者与时间，存在 Y 文档里，不进正文 Markdown */
export interface BlockMeta {
  createdBy: string
  createdAt: number
  updatedBy: string
  updatedAt: number
}

/** awareness 里的光标：Y.RelativePosition 的 JSON */
export interface PresenceCursor {
  anchor: unknown
  head: unknown
}

export interface PresenceState {
  user: ResolvedUser
  cursor?: PresenceCursor | null
  /** Agent 正在流式写入 */
  typing?: boolean
  /** 正在回复的评论线程 */
  replying?: string | null
}

export interface Peer extends PresenceState {
  clientID: number
  /** 是否本机当前编辑器 */
  self: boolean
}

const PALETTE = ['#E5484D', '#F76B15', '#FFB224', '#30A46C', '#12A594', '#0090FF', '#3E63DD', '#8E4EC6', '#D6409F']

/** 按 id 稳定取色 */
export function colorOf(id: string): string {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return PALETTE[Math.abs(h) % PALETTE.length]!
}

export function resolveUser(user: InkUser, kind: PeerKind): ResolvedUser {
  return { id: user.id, name: user.name, color: user.color ?? colorOf(user.id), avatar: user.avatar, kind }
}
