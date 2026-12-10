<script setup lang="ts">
import { computed, ref } from 'vue'
import BackendCard from '../components/BackendCard.vue'
import BackendForm from '../components/BackendForm.vue'
import ConnectionPath from '../components/ConnectionPath.vue'
import { STATUS_REFRESH_MS, useBackends } from '../composables/useBackends'
import type { Backend, NewBackend } from '../types'

const endpoint = `${window.location.origin}/mcp`
const copied = ref(false)
const failed = ref(false)

const { backends, loading, loadError, statuses, checking, statusError, refresh, create, update, remove } = useBackends()
// 至少一個後端確認在線才畫成接通
const connected = computed(() => !statusError.value && !!statuses.value?.some((s) => s.state === 'online'))
const statusOf = (name: string) => statuses.value?.find((s) => s.name === name)

/** 目前開著的表單：null 沒開、'new' 新增、其他是正在編輯的後端名稱。 */
const editing = ref<string | null>(null)
const busy = computed(() => create.isPending.value || update.isPending.value || remove.isPending.value)

function open(target: string) {
  create.reset()
  update.reset()
  remove.reset()
  editing.value = target
}
const close = () => (editing.value = null)

const add = (value: NewBackend) => create.mutate(value, { onSuccess: close })
const save = (name: string, { url, token }: NewBackend) =>
  update.mutate({ name, changes: { url, token } }, { onSuccess: close })

/** 卡片上的操作（啟用、停用、刪除）失敗時，訊息只掛在那張卡片上。 */
function cardError(backend: Backend): string | null {
  if (update.variables.value?.name === backend.name) return update.error.value?.message ?? null
  if (remove.variables.value === backend.name) return remove.error.value?.message ?? null
  return null
}

async function copy() {
  failed.value = false
  try {
    await navigator.clipboard.writeText(endpoint)
    copied.value = true
  } catch {
    copied.value = false
    failed.value = true
  }
}
</script>

<template>
  <section class="stack">
    <ConnectionPath from="AI 助理" :pending="!connected" />

    <div class="intro">
      <h1>一個網址，連到所有工具</h1>
      <p class="muted">把下面的網址填進 connector 即可。</p>
    </div>

    <div class="card">
      <strong>MCP 網址</strong>
      <code>{{ endpoint }}</code>
      <button type="button" class="button button-primary" @click="copy">{{ copied ? '已複製' : '複製網址' }}</button>
      <p v-if="failed" class="error" role="alert">無法複製，請手動選取網址。</p>
    </div>

    <p v-if="loading" class="muted">載入中…</p>
    <p v-else-if="loadError" class="card error" role="alert">{{ loadError }}</p>

    <template v-else>
      <p v-if="statusError" class="error" role="alert">{{ statusError }}</p>
      <p v-if="!backends?.length" class="muted">還沒有任何後端。</p>

      <template v-for="backend in backends" :key="backend.name">
        <BackendForm
          v-if="editing === backend.name"
          :backend="backend"
          :busy="busy"
          :error="update.error.value?.message ?? null"
          @submit="save(backend.name, $event)"
          @cancel="close"
        />
        <BackendCard
          v-else
          :backend="backend"
          :status="statusOf(backend.name)"
          :unknown="!!statusError"
          :busy="busy"
          :error="cardError(backend)"
          @edit="open(backend.name)"
          @toggle="update.mutate({ name: backend.name, changes: { enabled: !backend.enabled } })"
          @remove="remove.mutate(backend.name)"
        />
      </template>

      <BackendForm
        v-if="editing === 'new'"
        :busy="busy"
        :error="create.error.value?.message ?? null"
        @submit="add"
        @cancel="close"
      />
      <div class="actions">
        <button v-if="editing !== 'new'" type="button" class="button" @click="open('new')">新增後端</button>
        <button type="button" class="button" :disabled="checking" @click="refresh()">
          {{ checking ? '檢查中…' : '重新檢查' }}
        </button>
      </div>
      <p class="hint">開著這個頁面時，每 {{ STATUS_REFRESH_MS / 1000 }} 秒會自動更新。</p>
    </template>
  </section>
</template>
