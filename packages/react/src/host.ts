import { type Editor, Extension } from '@tiptap/core'

export interface HostOptions {
  /** 上传文件，返回可访问的 URL；不传时图片以 data URL 内联进文档 */
  uploadFile?: (file: File) => Promise<string>
}

/** 宿主注入的适配器，挂在 editor.storage.inkHost 上，供 NodeView / 插件读取最新值 */
export const InkHost = Extension.create<Record<string, never>, { current: HostOptions }>({
  name: 'inkHost',
  addStorage: () => ({ current: {} }),
})

export const hostOf = (editor: Editor): HostOptions =>
  (editor.storage as unknown as { inkHost?: { current: HostOptions } }).inkHost?.current ?? {}
