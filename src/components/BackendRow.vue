<script setup lang="ts">
/** 清單上的一列：只放辨識（名稱、主機）與狀態，說明與設定都在內頁。列高固定，狀況回來時不會變。 */
import { computed } from 'vue'
import type { Backend, BackendStatus } from '../types'
import { hostOf } from '../utils/format'
import { statusView } from '../utils/backendMessages'
import AppIcon from './AppIcon.vue'
import StatusMark from './StatusMark.vue'

const props = defineProps<{
  backend: Backend
  status: BackendStatus | undefined
  /** 整批狀況取得失敗時為 true：不顯示可能過期的狀況。 */
  unknown: boolean
}>()

const view = computed(() => statusView(props.status, props.unknown))
const tools = computed(() => {
  const s = props.status
  return !props.unknown && s?.state === 'online' && s.tool_count !== null ? `${s.tool_count} 個工具` : ''
})
</script>

<template>
  <RouterLink class="row" :to="{ name: 'backend', params: { name: backend.name } }">
    <StatusMark :tone="view.tone" />
    <span class="row-main">
      <strong class="row-title">{{ backend.name }}</strong>
      <span class="row-sub">{{ hostOf(backend.url) }}</span>
    </span>
    <span class="row-side">
      <span class="row-label" :class="`tone-${view.tone}`">{{ view.label }}</span>
      <span class="row-meta">{{ tools }}</span>
    </span>
    <AppIcon name="chevron-right" />
  </RouterLink>
</template>
