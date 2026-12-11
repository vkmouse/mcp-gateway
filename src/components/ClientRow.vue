<script setup lang="ts">
/** 客戶端清單上的一列：名稱、回呼主機與最後換發時間。沒有內頁，不能點。 */
import type { Client } from '../types'
import { dateTimeText, hostOf } from '../utils/backendMessages'

defineProps<{ client: Client }>()
</script>

<template>
  <div class="row">
    <span class="row-main">
      <strong class="row-title">{{ client.client_name }}</strong>
      <span class="row-sub">{{ hostOf(client.redirect_uri) }}</span>
    </span>
    <span class="row-side">
      <span class="row-meta">最後換發</span>
      <span class="row-label">{{ dateTimeText(client.last_issued_at) }}</span>
    </span>
  </div>
</template>
