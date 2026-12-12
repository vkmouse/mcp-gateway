<script setup lang="ts">
/** 後端內頁的工具區塊：列出工具名稱（帶前綴）與說明，各種狀態都在這裡處理。 */
import { computed, ref } from 'vue'
import { useBackendTools } from '../composables/useBackends'
import { timeText } from '../utils/format'
import StatusMark from './StatusMark.vue'

const props = defineProps<{ name: string; enabled: boolean }>()

/** 工具超過這個數量才出現篩選框。 */
const FILTER_FROM = 13

const { toolList, loading, error } = useBackendTools(() => props.name)

const tools = computed(() => toolList.value?.tools ?? [])
const query = ref('')
const shown = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return tools.value
  return tools.value.filter((t) => `${t.name}\n${t.description ?? t.title ?? ''}`.toLowerCase().includes(q))
})
const fetchedAt = computed(() => (toolList.value?.fetched_at != null ? timeText(toolList.value.fetched_at) : null))
</script>

<template>
  <section class="group" aria-labelledby="tools-title">
    <div class="group-head">
      <h2 id="tools-title" class="group-title">
        工具
        <span v-if="toolList" class="hint">{{ tools.length }}</span>
      </h2>
    </div>

    <p v-if="!enabled" class="hint">已停用，客戶端看不到這些工具。</p>

    <label v-if="tools.length >= FILTER_FROM" class="field">
      <span class="visually-hidden">篩選工具</span>
      <input v-model="query" type="search" placeholder="依名稱或說明篩選" autocomplete="off" />
    </label>

    <ul class="card list tool-list" :aria-busy="loading">
      <template v-if="loading">
        <li v-for="i in 3" :key="i" class="tool" aria-hidden="true">
          <span class="skeleton" :style="{ width: '34%' }"></span>
          <span class="skeleton" :style="{ width: '72%', height: '0.75rem' }"></span>
        </li>
      </template>

      <li v-else-if="error" class="tool tool-notice" role="alert">
        <StatusMark tone="bad" />
        <p class="error">{{ error }}</p>
      </li>

      <li v-else-if="!tools.length" class="tool tool-notice">
        <StatusMark tone="off" />
        <p v-if="fetchedAt === null" class="muted">還沒有取得工具清單。後端連線正常後，重新整理此頁即可看到。</p>
        <p v-else class="muted">這個後端目前沒有提供工具。</p>
      </li>

      <li v-else-if="!shown.length" class="tool tool-notice">
        <StatusMark tone="off" />
        <p class="muted">沒有符合的工具。</p>
      </li>

      <li v-for="tool in shown" v-else :key="tool.name" class="tool">
        <code class="tool-name"><span class="tool-prefix">{{ name }}__</span>{{ tool.name }}</code>
        <p v-if="tool.description ?? tool.title" class="tool-desc">{{ tool.description ?? tool.title }}</p>
      </li>
    </ul>

    <p v-if="toolList?.stale && fetchedAt" class="warn" role="status">無法連到後端，顯示的是 {{ fetchedAt }} 取得的清單。</p>
    <p v-else-if="fetchedAt" class="hint">清單取得於 {{ fetchedAt }}</p>
  </section>
</template>

<style scoped>
.tool-list {
  margin: 0;
  list-style: none;
}

.tool {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 0.75rem 1rem;
}

.tool + .tool {
  border-top: 1px solid var(--line);
}

/* 載入中的骨架與訊息列：訊息列的記號與文字並排 */
.tool-notice {
  flex-direction: row;
  align-items: flex-start;
  gap: 0.75rem;
}

.tool-notice .mark {
  margin-top: 0.4rem;
}

.tool-name {
  overflow-wrap: anywhere;
  color: var(--ink);
  font-size: 0.875rem;
  font-weight: 600;
}

.tool-prefix {
  color: var(--muted);
  font-weight: 400;
}

/* 說明最多兩行，超過省略 */
.tool-desc {
  display: -webkit-box;
  margin: 0;
  overflow: hidden;
  color: var(--muted);
  font-size: 0.875rem;
  line-height: 1.5;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
}
</style>
