import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { type ContextMenuContext, type ContextMenuStore, type InkContextMenuItem, resolveMenuItems } from './store'

export type ContextMenuItemsFn = (ctx: ContextMenuContext) => InkContextMenuItem[]

const MENU_ATTR = 'data-ink-context-menu'

/**
 * 接管编辑器内的 contextmenu：按住 Shift 右键保留浏览器原生菜单；触屏模式（getTouch()）下完全不接管。
 * 菜单打开期间编辑器保持焦点（菜单项 mousedown 时 preventDefault），键盘事件经 handleKeyDown 交给 store。
 * 文档变化、选区变化、失焦、滚动、窗口尺寸变化都会关闭菜单。
 */
export function contextMenuExtension(store: ContextMenuStore, getItems: () => ContextMenuItemsFn | null, getTouch: () => boolean = () => false) {
  const open = (view: EditorView, event: MouseEvent, editor: ContextMenuContext['editor']) => {
    const fn = getItems()
    if (!fn) return false
    const keyboard = event.button === 0 && event.clientX === 0 && event.clientY === 0
    let { selection } = view.state
    let pos = selection.head
    if (!keyboard) {
      const hit = view.posAtCoords({ left: event.clientX, top: event.clientY })
      if (hit) pos = hit.pos
      // 点在选区外：光标移到右键处；点在选区内：保留选区
      if (hit && (selection.empty || pos < selection.from || pos > selection.to)) {
        view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))))
        selection = view.state.selection
      }
    }
    if (!view.hasFocus()) view.focus()
    const ctx: ContextMenuContext = {
      editor,
      pos,
      empty: selection.empty,
      target: keyboard ? view.dom : (event.target as Element | null),
      event,
    }
    const items = resolveMenuItems(fn(ctx), ctx)
    if (!items.length) return false
    let { clientX: x, clientY: y } = event
    if (keyboard) {
      const c = view.coordsAtPos(selection.head)
      x = c.left
      y = c.bottom
    }
    store.show({ x, y, items, ctx, keyboard })
    return true
  }

  return Extension.create({
    name: 'inkContextMenu',
    // 键盘处理要先于斜杠菜单等扩展
    priority: 1000,

    addProseMirrorPlugins() {
      const editor = this.editor
      return [
        new Plugin({
          key: new PluginKey('inkContextMenu'),
          props: {
            handleKeyDown: (_view, event) => {
              if (!store.state.open) return false
              const handled = store.key(event)
              if (handled) event.preventDefault()
              return handled
            },
            handleDOMEvents: {
              contextmenu: (view, event) => {
                // 触屏：长按交给系统原生选区与菜单，不接管
                if (getTouch() || event.shiftKey) return false
                if (open(view, event, editor)) {
                  event.preventDefault()
                  return true
                }
                return false
              },
              pointerdown: () => {
                // 右键的 pointerdown 先于 contextmenu：先关掉旧菜单，随后在新位置重新打开
                if (store.state.open) store.close()
                return false
              },
            },
          },
          view: () => {
            const onScroll = (e: Event) => {
              if (e.target instanceof Element && e.target.closest(`[${MENU_ATTR}]`)) return
              store.close()
            }
            const close = () => store.close()
            window.addEventListener('scroll', onScroll, true)
            window.addEventListener('resize', close)
            window.addEventListener('blur', close)
            return {
              update: (view, prev) => {
                if (store.state.open && (!view.state.doc.eq(prev.doc) || !view.state.selection.eq(prev.selection))) {
                  store.close()
                }
              },
              destroy: () => {
                store.close()
                window.removeEventListener('scroll', onScroll, true)
                window.removeEventListener('resize', close)
                window.removeEventListener('blur', close)
              },
            }
          },
        }),
      ]
    },

    onBlur() {
      store.close()
    },
  })
}

export { MENU_ATTR }
