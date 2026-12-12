<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import BackendForm from '../components/BackendForm.vue'
import BackendTools from '../components/BackendTools.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import StatusMark from '../components/StatusMark.vue'
import { useBackends } from '../composables/useBackends'
import type { Backend, NewBackend } from '../types'
import { statusDetail, statusView } from '../utils/backendMessages'
import { checkedAtText } from '../utils/format'

const props = defineProps<{ name: string }>()

const router = useRouter()
const { backends, loading, loadError, statuses, statusError, update, toggle, remove } = useBackends()

// 刪除成功後清單會先重查，這時清單裡已經沒有它；留著最後看到的樣子，直到導回首頁，才不會閃出「找不到」
const lastSeen = ref<Backend>()
const current = computed(() => backends.value?.find((b) => b.name === props.name))
watch(current, (b) => b && (lastSeen.value = b), { immediate: true })
const backend = computed(() => current.value ?? (lastSeen.value?.name === props.name ? lastSeen.value : undefined))

const status = computed(() => statuses.value?.find((s) => s.name === props.name))
const view = computed(() => statusView(status.value, !!statusError.value))
const toggleError = computed(() => toggle.error.value?.message ?? null)

const home = () => router.push({ name: 'home' })
const save = ({ url, token }: NewBackend) => update.mutate({ name: props.name, changes: { url, token } }, { onSuccess: home })

const confirming = ref(false)
function cancelRemove() {
  confirming.value = false
  remove.reset()
}
const confirmRemove = () => remove.mutate(props.name, { onSuccess: home })
</script>

<template>
  <section class="stack">
    <RouterLink class="back" :to="{ name: 'home' }"><AppIcon name="chevron-left" />總覽</RouterLink>

    <template v-if="loading">
      <div class="intro" aria-busy="true">
        <span class="skeleton" style="width: 40%; height: 2.25rem"></span>
        <span class="skeleton" style="width: 70%"></span>
      </div>
      <div class="card" style="height: 9.5rem" aria-hidden="true"></div>
    </template>

    <div v-else-if="loadError" class="card notice" role="alert">
      <StatusMark tone="bad" />
      <p class="error">{{ loadError }}</p>
    </div>

    <div v-else-if="!backend" class="card notice">
      <StatusMark tone="off" />
      <p>找不到名為「{{ name }}」的後端，它可能已經被刪除。</p>
    </div>

    <template v-else>
      <div class="intro">
        <h1>{{ backend.name }}</h1>
        <p class="backend-url">{{ backend.url }}</p>
      </div>

      <div class="card">
        <div class="status-head">
          <span class="status-label" :class="`tone-${view.tone}`" role="status">
            <StatusMark :tone="view.tone" />{{ view.label }}
          </span>
          <button type="button" class="button" :disabled="toggle.isPending.value" @click="toggle.mutate({ name, enabled: !backend.enabled })">
            {{ backend.enabled ? '停用後端' : '啟用後端' }}
          </button>
        </div>
        <!-- 說明與時間先預留位置，狀況回來時這張卡片不會變高 -->
        <p class="detail" :class="{ error: toggleError }">{{ toggleError ?? statusDetail(status, statusError) }}</p>
        <p class="hint checked">{{ status && !statusError ? `上次檢查 ${checkedAtText(status.checked_at)}` : '' }}</p>
      </div>

      <BackendTools :name="backend.name" :enabled="backend.enabled" />

      <BackendForm
        title="連線設定"
        :backend="backend"
        submit-label="儲存"
        busy-label="儲存中…"
        :busy="update.isPending.value"
        :error="update.error.value?.message ?? null"
        @submit="save"
        @cancel="home"
      />

      <div class="danger-zone">
        <div>
          <h2 class="card-title">刪除後端</h2>
          <p class="hint">刪除後，它的工具會從清單移除，無法復原。</p>
        </div>
        <button type="button" class="button button-danger" @click="confirming = true">刪除後端</button>
      </div>
    </template>

    <ConfirmDialog
      :open="confirming"
      :title="`刪除「${name}」？`"
      message="它的工具會立刻從清單移除，這個動作無法復原。"
      confirm-label="刪除"
      :busy="remove.isPending.value"
      :error="remove.error.value?.message ?? null"
      @confirm="confirmRemove"
      @cancel="cancelRemove"
    />
  </section>
</template>

<style scoped>
.backend-url {
  margin: 0;
  color: var(--muted);
  font-family: var(--mono);
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}

.status-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.status-label {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 600;
}

/* 預留說明的高度，狀況回來時這張卡片不會變高：寬螢幕一行放得下，窄螢幕最多兩行 */
.detail {
  min-height: 1.6em;
}

@media (max-width: 40rem) {
  .detail {
    min-height: 3.2em;
  }
}

.checked {
  min-height: 1.5em;
}
</style>
