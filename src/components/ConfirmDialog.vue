<script setup lang="ts">
/**
 * 確認對話框（原生 <dialog>）：疊在畫面上，不會推動原本的版面。
 * 預設焦點在「取消」，按 Esc 或點背景也是取消；處理中不能關。
 */
import { useId } from 'vue'
import { useModalDialog } from '../composables/useModalDialog'

const props = defineProps<{
  open: boolean
  title: string
  message: string
  confirmLabel: string
  busy: boolean
  error: string | null
}>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()

// 同一頁可能疊兩個對話框，id 不能寫死
const titleId = useId()
const messageId = useId()
const { dialog, onEscape, onBackdrop } = useModalDialog({
  open: () => props.open,
  busy: () => props.busy,
  cancel: () => emit('cancel'),
})
</script>

<template>
  <dialog
    ref="dialog"
    class="dialog"
    :aria-labelledby="titleId"
    :aria-describedby="messageId"
    @cancel="onEscape"
    @click="onBackdrop"
  >
    <div class="dialog-body">
      <h2 :id="titleId" class="card-title">{{ title }}</h2>
      <p :id="messageId" class="muted">{{ message }}</p>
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
