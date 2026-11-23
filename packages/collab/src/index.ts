export * from './types'
export { memoryPersistence, indexedDBPersistence, type PersistenceAdapter, type IndexedDBPersistenceOptions } from './persistence'
export { broadcastChannelTransport, type Transport, type TransportContext } from './transport'
export {
  InkwellDoc,
  createInkwellDoc,
  registerClient,
  touchBlocks,
  PERSISTENCE_ORIGIN,
  SEED_ORIGIN,
  META_ORIGIN,
  type InkwellDocOptions,
  type Version,
  type VersionsApi,
} from './doc'
export { joinAgent, type AgentEnv, type AgentPeer, type AgentStream, type StreamOptions, type StreamTarget } from './agent'
export { InkCollab, authorViewKey, remoteFlashKey, type InkCollabOptions } from './extension'
export { diffBlocks, type BlockChange } from './diff'
export {
  authorSegments,
  blockRelativePosition,
  findYBlock,
  fragmentSize,
  pmFromRelative,
  relativeFromPm,
  type AuthorSegment,
} from './ywalk'
export {
  AGENT_ORIGIN,
  commentRange,
  commentsToMarkdown,
  createAnchor,
  createCommentId,
  isDetached,
  mentionsIn,
  type CommentAnchor,
  type CommentMessage,
  type CommentReaction,
  type CommentStream,
  type CommentThread,
  type CommentsApi,
  type MentionEvent,
} from './comments'
export { InkComments, commentsKey, type CommentsPluginState } from './commentsExtension'
export { blocksInRanges, changedRanges } from './touched'
export {
  checkout,
  docText,
  FileConflict,
  formatSyncReport,
  importFile,
  readDocId,
  status,
  sync,
  SYNC_ORIGIN,
  unknownTypes,
  withDocId,
  type BaseStore,
  type CheckoutOptions,
  type FileAdapter,
  type Overlap,
  type RemoteChange,
  type SyncEnv,
  type SyncIO,
  type SyncOptions,
  type SyncReport,
  type WorkingCopy,
  type WorkingCopyStatus,
} from './sync'
export { diffText, type TextEdit } from './textdiff'
export {
  decodeRecords,
  encodeRecord,
  fileSystemAccessIO,
  inkFolderPersistence,
  inkFolderTransport,
  memoryInkIO,
  type InkFolderPersistence,
  type InkFolderTransportOptions,
  type InkStoreIO,
  type InkStoreOptions,
} from './inkfolder'
