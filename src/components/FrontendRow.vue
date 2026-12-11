<script setup lang="ts">
/** 前端清單上的一列：名稱、來源與最後使用時間。沒有內頁，不能點。 */
import type { Frontend } from '../types'
import { lastUsedText } from '../utils/backendMessages'

defineProps<{ frontend: Frontend }>()
</script>

<template>
  <div class="row">
    <span class="row-main">
      <strong class="row-title">{{ frontend.name }}</strong>
      <span class="row-sub">{{ frontend.detail }}</span>
    </span>
    <span class="row-side">
      <span class="row-meta">最後使用</span>
      <span class="row-label">{{ lastUsedText(frontend.last_used_at) }}</span>
    </span>
  </div>
</template>
