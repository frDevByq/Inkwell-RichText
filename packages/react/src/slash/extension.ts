import { filterSlashCommands } from '@inkwell/core'
import { Extension } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import Suggestion from '@tiptap/suggestion'
import type { InkSlashCommand, SlashStore } from './store'

/** `/` 触发；中文输入法下 `/` 常被打成 `、`，一并支持 */
export function slashExtension(store: SlashStore, getCommands: () => InkSlashCommand[]) {
  return Extension.create({
    name: 'inkSlash',
    addProseMirrorPlugins() {
      return ['/', '、'].map((char) =>
        Suggestion<InkSlashCommand, InkSlashCommand>({
          editor: this.editor,
          char,
          pluginKey: new PluginKey(`inkSlash${char}`),
          allowedPrefixes: null,
          items: ({ query }) => filterSlashCommands(getCommands(), query, store.recent),
          command: ({ editor, range, props }) => props.run({ editor, range }),
          allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
          render: () => ({
            onStart: (p) => store.show({ query: p.query, items: p.items, rect: p.clientRect ?? null, command: p.command }),
            onUpdate: (p) => store.show({ query: p.query, items: p.items, rect: p.clientRect ?? null, command: p.command }),
            onExit: () => store.close(),
            onKeyDown: ({ event }) => store.key(event),
          }),
        }),
      )
    },
  })
}
