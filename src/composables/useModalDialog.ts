import { onMounted, ref, watch } from 'vue'

/**
 * 原生 <dialog> 的開關規則，確認框與設定框共用：
 * 開關由呼叫端的狀態決定；按 Esc 或點背景等於取消；處理中不能關。
 */
export function useModalDialog(state: { open: () => boolean; busy: () => boolean; cancel: () => void }) {
  const dialog = ref<HTMLDialogElement | null>(null)

  function sync() {
    const el = dialog.value
    if (!el) return
    if (state.open() && !el.open) {
      if (typeof el.showModal === 'function') el.showModal()
      else el.setAttribute('open', '')
    } else if (!state.open() && el.open) {
      if (typeof el.close === 'function') el.close()
      else el.removeAttribute('open')
    }
  }

  onMounted(sync)
  // post：打開前內容要先畫好，瀏覽器才找得到要聚焦的元素
  watch(state.open, sync, { flush: 'post' })

  /** Esc：不讓瀏覽器自己關，交給上層用 open 控制。 */
  function onEscape(event: Event) {
    event.preventDefault()
    if (!state.busy()) state.cancel()
  }

  /** 點到對話框本身（不是裡面的內容）就是點到背景。 */
  function onBackdrop(event: MouseEvent) {
    if (event.target === dialog.value && !state.busy()) state.cancel()
  }

  return { dialog, onEscape, onBackdrop }
}
