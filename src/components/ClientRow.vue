<script setup lang="ts">
/** 前端清單上的一列：名稱、回呼主機與最後換發時間。沒有內頁，不能點。 */
import type { Frontend } from '../types'
import { dateTimeText, hostOf } from '../utils/backendMessages'

defineProps<{ frontend: Frontend }>()
</script>

<template>
  <div class="row">
    <span class="row-main">
      <strong class="row-title">{{ frontend.client_name }}</strong>
      <span class="row-sub">{{ hostOf(frontend.redirect_uri) }}</span>
    </span>
    <span class="row-side">
      <span class="row-meta">最後換發</span>
      <span class="row-label">{{ dateTimeText(frontend.last_issued_at) }}</span>
    </span>
  </div>
</template>
