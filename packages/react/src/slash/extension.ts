import { filterSlashCommands, insertedRanges } from '@inkwell/core'
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import Suggestion from '@tiptap/suggestion'
import type { InkSlashCommand, SlashStore } from './store'

/** `/` 触发；中文输入法下 `/` 常被打成 `、`，一并支持 */
const TRIGGERS = ['/', '、']

/**
 * 「布防」位置：只有用户在文本块开头亲手输入触发字符时才记录，菜单退出后清空。
 * 菜单只在布防位置打开，所以：
 * - 只在行首响应；
 * - 每次输入只触发一次，Esc / 选中 / 移走光标后，再把光标放回 `/` 后面不会重新打开；
 * - 粘贴、拖入、撤销恢复出来的 `/` 不触发。
 */
const armKey = new PluginKey<number | null>('inkSlashArm')
type ArmMeta = { disarm: true }

function disarm(view: EditorView) {
  if (view.isDestroyed || armKey.getState(view.state) == null) return
  view.dispatch(view.state.tr.setMeta(armKey, { disarm: true } satisfies ArmMeta).setMeta('addToHistory', false))
}

const armPlugin = () =>
  new Plugin<number | null>({
    key: armKey,
    state: {
      init: () => null,
      apply(tr, armed) {
        if ((tr.getMeta(armKey) as ArmMeta | undefined)?.disarm) return null
        if (armed != null) {
          const r = tr.mapping.mapResult(armed, 1)
          armed = r.deleted ? null : r.pos
        }
        if (!tr.docChanged) return armed
        const ui = tr.getMeta('uiEvent')
        if (ui === 'paste' || ui === 'drop' || tr.getMeta('history$')) return armed
        const ranges = insertedRanges(tr)
        if (ranges.length !== 1) return armed
        const [from, to] = ranges[0]!
        const $from = tr.doc.resolve(from)
        if (
          TRIGGERS.includes(tr.doc.textBetween(from, to)) &&
          $from.parent.isTextblock &&
          !$from.parent.type.spec.code &&
          $from.parentOffset === 0
        ) {
          return from
        }
        return armed
      },
    },
  })

export function slashExtension(store: SlashStore, getCommands: () => InkSlashCommand[]) {
  return Extension.create({
    name: 'inkSlash',
    addProseMirrorPlugins() {
      const editor = this.editor
      store.onDismiss = () => disarm(editor.view)
      return [
        // 必须排在 Suggestion 前面：Suggestion 的 allow 读取的是同一事务中已更新的布防状态
        armPlugin(),
        ...TRIGGERS.map((char) =>
          Suggestion<InkSlashCommand, InkSlashCommand>({
            editor,
            char,
            pluginKey: new PluginKey(`inkSlash${char}`),
            startOfLine: true,
            allowedPrefixes: null,
            items: ({ query }) => filterSlashCommands(getCommands(), query, store.recent),
            command: ({ editor, range, props }) => props.run({ editor, range }),
            allow: ({ state, range }) => armKey.getState(state) === range.from,
            render: () => ({
              onStart: (p) => store.show({ query: p.query, items: p.items, rect: p.clientRect ?? null, command: p.command }),
              onUpdate: (p) => store.show({ query: p.query, items: p.items, rect: p.clientRect ?? null, command: p.command }),
              onExit: (p) => {
                store.close()
                // 退出即撤防；不能在视图更新过程中同步 dispatch
                setTimeout(() => disarm(p.editor.view), 0)
              },
              onKeyDown: ({ event }) => store.key(event),
            }),
          }),
        ),
      ]
    },
  })
}
