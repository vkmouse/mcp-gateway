<script setup lang="ts">
/** 客戶端設定：改名與解除綁定。解除綁定要再確認一次，確認框疊在這個對話框上面。 */
import { computed, ref, useId, watch } from 'vue'
import { useClientActions } from '../composables/useClients'
import { useModalDialog } from '../composables/useModalDialog'
import type { Client } from '../types'
import { hostOf, shortDateTime } from '../utils/format'
import ConfirmDialog from './ConfirmDialog.vue'

/** 和伺服器的 MAX_CLIENT_NAME_LENGTH 一致。 */
const MAX_NAME_LENGTH = 100

/** 有值就開啟。 */
const props = defineProps<{ client: Client | undefined }>()
const emit = defineEmits<{ close: [] }>()

const { rename, unbind } = useClientActions()

const name = ref('')
const confirming = ref(false)
watch(
  () => props.client,
  (client) => {
    name.value = client?.client_name ?? ''
    confirming.value = false
    rename.reset()
    unbind.reset()
  },
  { immediate: true },
)

const busy = computed(() => rename.isPending.value || unbind.isPending.value)
const canSave = computed(() => {
  const next = name.value.trim()
  return !busy.value && next !== '' && next !== props.client?.client_name
})

function save() {
  if (!props.client || !canSave.value) return
  rename.mutate({ id: props.client.client_id, name: name.value.trim() }, { onSuccess: () => emit('close') })
}

function cancelUnbind() {
  confirming.value = false
  unbind.reset()
}

function confirmUnbind() {
  if (!props.client) return
  unbind.mutate(props.client.client_id, {
    onSuccess: () => {
      confirming.value = false
      emit('close')
    },
  })
}

const titleId = useId()
const { dialog, onEscape, onBackdrop } = useModalDialog({
  open: () => !!props.client,
  busy: () => busy.value,
  cancel: () => emit('close'),
})
</script>

<template>
  <dialog ref="dialog" class="dialog client-dialog" :aria-labelledby="titleId" @cancel="onEscape" @click="onBackdrop">
    <div v-if="client" class="dialog-body">
      <h2 :id="titleId" class="card-title">客戶端設定</h2>

      <form class="settings" @submit.prevent="save">
        <label class="field">
          名稱
          <input v-model="name" type="text" :maxlength="MAX_NAME_LENGTH" autocomplete="off" />
          <span class="hint">顯示在這個頁面與授權核准頁。</span>
        </label>

        <dl class="facts">
          <dt>來源</dt>
          <dd>{{ hostOf(client.redirect_uri) }}</dd>
          <dt>最後換發</dt>
          <dd>{{ shortDateTime(client.last_issued_at) }}</dd>
        </dl>

        <p v-if="rename.error.value" class="error" role="alert">{{ rename.error.value.message }}</p>
        <div class="actions">
          <button type="button" class="button" :disabled="busy" @click="emit('close')">取消</button>
          <button type="submit" class="button button-primary" :disabled="!canSave">
            {{ rename.isPending.value ? '儲存中…' : '儲存' }}
          </button>
        </div>
      </form>

      <div class="danger-zone">
        <div>
          <h3 class="card-title">解除綁定</h3>
          <p class="hint">客戶端會立即失去連線，要再使用必須重新授權。</p>
        </div>
        <button type="button" class="button button-danger" :disabled="busy" @click="confirming = true">解除綁定</button>
      </div>
    </div>
  </dialog>

  <ConfirmDialog
    :open="confirming"
    :title="`解除「${client?.client_name ?? ''}」的綁定？`"
    :message="`${client?.client_name ?? ''} 的授權會立即失效，它無法再使用任何工具。要再使用時，必須在客戶端重新授權，並在核准頁按同意。`"
    confirm-label="解除綁定"
    :busy="unbind.isPending.value"
    :error="unbind.error.value?.message ?? null"
    @confirm="confirmUnbind"
    @cancel="cancelUnbind"
  />
</template>

<style scoped>
.settings {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.facts {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 0.25rem 1rem;
  margin: 0;
  font-size: 0.875rem;
}

.facts dt {
  color: var(--muted);
}

.facts dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.danger-zone .card-title,
.danger-zone .hint {
  margin: 0;
}
</style>
