<script setup lang="ts">
/**
 * 確認對話框（原生 <dialog>）：疊在畫面上，不會推動原本的版面。
 * 預設焦點在「取消」，按 Esc 或點背景也是取消；處理中不能關。
 */
import { onMounted, ref, watch } from 'vue'

const props = defineProps<{
  open: boolean
  title: string
  message: string
  confirmLabel: string
  busy: boolean
  error: string | null
}>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()

const dialog = ref<HTMLDialogElement | null>(null)

function sync() {
  const el = dialog.value
  if (!el) return
  if (props.open && !el.open) {
    if (typeof el.showModal === 'function') el.showModal()
    else el.setAttribute('open', '')
  } else if (!props.open && el.open) {
    if (typeof el.close === 'function') el.close()
    else el.removeAttribute('open')
  }
}

onMounted(sync)
watch(() => props.open, sync)

/** Esc：不讓瀏覽器自己關，交給上層用 open 控制。 */
function onEscape(event: Event) {
  event.preventDefault()
  if (!props.busy) emit('cancel')
}

/** 點到對話框本身（不是裡面的內容）就是點到背景。 */
function onBackdrop(event: MouseEvent) {
  if (event.target === dialog.value && !props.busy) emit('cancel')
}
</script>

<template>
  <dialog
    ref="dialog"
    class="dialog"
    aria-labelledby="dialog-title"
    aria-describedby="dialog-message"
    @cancel="onEscape"
    @click="onBackdrop"
  >
    <div class="body">
      <h2 id="dialog-title" class="card-title">{{ title }}</h2>
      <p id="dialog-message" class="muted">{{ message }}</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <div class="actions">
        <button type="button" class="button" autofocus :disabled="busy" @click="emit('cancel')">取消</button>
        <button type="button" class="button button-danger-solid" :disabled="busy" @click="emit('confirm')">
          {{ busy ? '處理中…' : confirmLabel }}
        </button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.dialog {
  width: min(28rem, calc(100vw - 2rem));
  padding: 0;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--card);
  color: var(--ink);
}

.dialog::backdrop {
  background: rgb(8 14 22 / 0.5);
}

.body {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1.5rem;
}

/* 動態只回應使用者的操作：對話框打開時淡入一下 */
@media (prefers-reduced-motion: no-preference) {
  .dialog[open] {
    animation: dialog-in 140ms ease-out;
  }

  .dialog[open]::backdrop {
    animation: backdrop-in 140ms ease-out;
  }
}

@keyframes dialog-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
}

@keyframes backdrop-in {
  from {
    opacity: 0;
  }
}
</style>
