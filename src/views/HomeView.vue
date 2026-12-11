<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import BackendRow from '../components/BackendRow.vue'
import ConnectionPath from '../components/ConnectionPath.vue'
import CopyField from '../components/CopyField.vue'
import FrontendRow from '../components/FrontendRow.vue'
import StatusMark from '../components/StatusMark.vue'
import { useBackendList } from '../composables/useBackends'
import { useFrontendList } from '../composables/useFrontends'
import { checkedAtText, latestCheck } from '../utils/backendMessages'

const endpoint = `${window.location.origin}/mcp`

const { backends, loading, loadError, reloadList, listFetching, statuses, checking, statusError, refresh } = useBackendList()
const {
  frontends,
  loading: frontendsLoading,
  fetching: frontendsFetching,
  loadError: frontendsError,
  refresh: refreshFrontends,
} = useFrontendList()

const updating = computed(() => listFetching.value || checking.value || frontendsFetching.value)
// 前端與後端一起更新
function update() {
  void reloadList()
  void refresh()
  void refreshFrontends()
}

// 至少一個後端確認在線才畫成接通
const connected = computed(() => !statusError.value && !!statuses.value?.some((s) => s.state === 'online'))
const onlineCount = computed(() => (statusError.value ? null : (statuses.value?.filter((s) => s.state === 'online').length ?? null)))
const lastCheck = computed(() => latestCheck(statuses.value))
const statusOf = (name: string) => statuses.value?.find((s) => s.name === name)
</script>

<template>
  <section class="stack">
    <ConnectionPath from="AI 助理" :pending="!connected" />

    <div class="intro">
      <h1>一個網址，連到所有工具</h1>
      <p class="muted">把下面的網址填進 connector 即可。</p>
    </div>

    <CopyField label="MCP 網址" :value="endpoint" />

    <div class="toolbar">
      <p class="hint">資料不會自動更新。</p>
      <button type="button" class="button update" :disabled="updating" @click="update">
        <AppIcon name="refresh" />{{ updating ? '更新中…' : '更新' }}
      </button>
    </div>

    <section class="group" aria-labelledby="backends-title">
      <div class="group-head">
        <h2 id="backends-title" class="group-title">
          後端
          <span v-if="onlineCount !== null && backends?.length" class="hint">{{ onlineCount }} / {{ backends.length }} 已連線</span>
        </h2>
        <div class="group-actions">
          <RouterLink class="button button-primary" :to="{ name: 'backend-new' }">新增後端</RouterLink>
        </div>
      </div>

      <div class="card list" :aria-busy="loading">
        <template v-if="loading">
          <div v-for="n in 3" :key="n" class="row is-skeleton" aria-hidden="true">
            <span class="skeleton" style="width: 14px; height: 14px; border-radius: 50%"></span>
            <span class="row-main">
              <span class="skeleton" style="width: 38%"></span>
              <span class="skeleton" style="width: 62%; height: 0.75rem"></span>
            </span>
          </div>
        </template>

        <div v-else-if="loadError" class="row" role="alert">
          <StatusMark tone="bad" />
          <p class="row-main error">{{ loadError }}</p>
          <button type="button" class="button" @click="reloadList()">重試</button>
        </div>

        <div v-else-if="!backends?.length" class="row">
          <StatusMark tone="off" />
          <p class="row-main muted">還沒有後端。新增一個，AI 助理才有工具可用。</p>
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
        <template v-if="checking">正在檢查連線狀況…</template>
        <span v-else-if="statusError" class="error" role="alert">{{ statusError }}</span>
        <template v-else-if="lastCheck">上次檢查 {{ checkedAtText(lastCheck) }}</template>
      </p>
    </section>

    <section class="group" aria-labelledby="frontends-title">
      <h2 id="frontends-title" class="group-title">前端</h2>

      <div class="card list frontends" :aria-busy="frontendsLoading">
        <div v-if="frontendsLoading" class="row is-skeleton" aria-hidden="true">
          <span class="row-main">
            <span class="skeleton" style="width: 38%"></span>
            <span class="skeleton" style="width: 62%; height: 0.75rem"></span>
          </span>
        </div>

        <div v-else-if="frontendsError" class="row" role="alert">
          <StatusMark tone="bad" />
          <p class="row-main error">{{ frontendsError }}</p>
        </div>

        <div v-else-if="!frontends?.length" class="row">
          <p class="row-main muted">還沒有前端連進來。</p>
        </div>

        <FrontendRow v-for="frontend in frontends" v-else :key="frontend.client_id" :frontend="frontend" />
      </div>

      <p class="hint">時間是客戶端最後一次換發 token 的時間，只能大概看出何時用過。</p>
    </section>
  </section>
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.update {
  gap: 0.5rem;
}

/* 最後一個元素：文字長短不影響任何東西，只預留一行高度避免載入時閃動 */
.foot {
  min-height: 1.5em;
}
</style>
