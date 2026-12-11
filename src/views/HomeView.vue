<script setup lang="ts">
import { computed, ref } from 'vue'
import BackendRow from '../components/BackendRow.vue'
import ClientDialog from '../components/ClientDialog.vue'
import ClientRow from '../components/ClientRow.vue'
import EndpointCopy from '../components/EndpointCopy.vue'
import StatusMark from '../components/StatusMark.vue'
import { useBackendList } from '../composables/useBackends'
import { useClientList } from '../composables/useClients'
import type { Client } from '../types'
import { latestCheck } from '../utils/backendMessages'
import { checkedAtText } from '../utils/format'

const endpoint = `${window.location.origin}/mcp`

const { backends, loading, loadError, statuses, checking, statusError } = useBackendList()
const { clients, loading: clientsLoading, loadError: clientsError } = useClientList()

/** 正在設定的客戶端；存的是打開當下那一筆，解除綁定後清單少了它，對話框也不會先空掉。 */
const editing = ref<Client>()

const onlineCount = computed(() => (statusError.value ? null : (statuses.value?.filter((s) => s.state === 'online').length ?? null)))
const lastCheck = computed(() => latestCheck(statuses.value))
const statusOf = (name: string) => statuses.value?.find((s) => s.name === name)
</script>

<template>
  <section class="stack">
    <h1 class="visually-hidden">總覽</h1>

    <EndpointCopy label="連線網址" description="在客戶端新增 connector 時填入這個網址。" :value="endpoint" />

    <section class="group" aria-labelledby="backends-title">
      <div class="group-head">
        <h2 id="backends-title" class="group-title">
          後端
          <span v-if="onlineCount !== null && backends?.length" class="hint">{{ onlineCount }} / {{ backends.length }} 已連線</span>
        </h2>
        <RouterLink class="button button-primary button-compact" :to="{ name: 'backend-new' }">新增後端</RouterLink>
      </div>

      <div class="card list" :aria-busy="loading">
        <template v-if="loading">
          <div v-for="n in 3" :key="n" class="row is-skeleton" aria-hidden="true">
            <span class="skeleton skeleton-dot"></span>
            <span class="row-main">
              <span class="skeleton" style="width: 38%"></span>
              <span class="skeleton" style="width: 62%; height: 0.75rem"></span>
            </span>
          </div>
        </template>

        <div v-else-if="loadError" class="row" role="alert">
          <StatusMark tone="bad" />
          <p class="row-main row-wide error">{{ loadError }}。重新整理頁面再試一次。</p>
        </div>

        <div v-else-if="!backends?.length" class="row">
          <StatusMark tone="off" />
          <p class="row-main row-wide muted">還沒有後端。新增後，它的工具會出現在客戶端。</p>
        </div>

        <BackendRow
          v-for="backend in backends"
          v-else
          :key="backend.name"
          :backend="backend"
          :status="statusOf(backend.name)"
          :unknown="!!statusError"
        />
      </div>

      <p class="hint foot">
        <template v-if="checking">檢查連線中…</template>
        <span v-else-if="statusError" class="error" role="alert">{{ statusError }}</span>
        <template v-else-if="lastCheck">狀態檢查於 {{ checkedAtText(lastCheck) }}</template>
      </p>
    </section>

    <section class="group" aria-labelledby="clients-title">
      <div class="group-head">
        <h2 id="clients-title" class="group-title">客戶端</h2>
      </div>

      <div class="card list clients" :aria-busy="clientsLoading">
        <div v-if="clientsLoading" class="row is-skeleton" aria-hidden="true">
          <span class="skeleton skeleton-dot"></span>
          <span class="row-main">
            <span class="skeleton" style="width: 38%"></span>
            <span class="skeleton" style="width: 62%; height: 0.75rem"></span>
          </span>
        </div>

        <div v-else-if="clientsError" class="row" role="alert">
          <StatusMark tone="bad" />
          <p class="row-main row-wide error">{{ clientsError }}</p>
        </div>

        <div v-else-if="!clients?.length" class="row">
          <StatusMark tone="off" />
          <p class="row-main row-wide muted">還沒有客戶端完成授權。在客戶端新增 connector 並核准後，會出現在這裡。</p>
        </div>

        <ClientRow v-for="client in clients" v-else :key="client.client_id" :client="client" @select="editing = client" />
      </div>

      <p class="hint">換發 token 的時間，可以用來推估最近一次使用。</p>
    </section>

    <ClientDialog :client="editing" @close="editing = undefined" />
  </section>
</template>

<style scoped>
/* 最後一個元素：文字長短不影響任何東西，只預留一行高度避免載入時閃動 */
.foot {
  min-height: 1.5em;
}
</style>
